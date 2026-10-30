import { describe, expect, it } from 'vitest';
import { loginSchema, passwordSchema, registerSchema } from './auth';

const valid = {
  email: '  Ada@Example.COM ',
  phoneCountry: 'US',
  phone: '(415) 555-2671',
  password: 'Correct horse battery 1',
  acceptTerms: true,
};

describe('registerSchema', () => {
  it('normalises email and phone', () => {
    const result = registerSchema.parse(valid);
    expect(result.email).toBe('ada@example.com');
    expect(result.phoneE164).toBe('+14155552671');
  });

  it('rejects short passwords, invalid phones, and unaccepted terms', () => {
    const result = registerSchema.safeParse({
      ...valid,
      password: 'short',
      phone: '123',
      acceptTerms: false,
    });
    expect(result.success).toBe(false);
    const paths = result.error?.issues.map((i) => i.path[0]);
    expect(paths).toEqual(expect.arrayContaining(['password', 'acceptTerms']));
  });

  it('rejects a phone number that belongs to a different country', () => {
    const result = registerSchema.safeParse({
      ...valid,
      phoneCountry: 'GB',
      phone: '+1 415 555 2671',
    });
    expect(result.success).toBe(false);
  });

  it('rejects unknown country codes', () => {
    expect(registerSchema.safeParse({ ...valid, phoneCountry: 'XX' }).success).toBe(false);
  });
});

describe('loginSchema', () => {
  it('defaults remember to false', () => {
    expect(loginSchema.parse({ email: 'a@b.co', password: 'x' }).remember).toBe(false);
  });
});

describe('passwordSchema', () => {
  it('needs 8 characters, a capital letter and a number', () => {
    expect(passwordSchema.safeParse('Abcdefg1').success).toBe(true);
    for (const bad of ['Abcdef1', 'abcdefg1', 'Abcdefgh']) {
      expect(passwordSchema.safeParse(bad).success).toBe(false);
    }
  });

  it('names what is missing', () => {
    const message = passwordSchema.safeParse('abc').error?.issues[0]?.message;
    expect(message).toBe(
      'Your password needs: at least 8 characters, one capital letter, one number',
    );
  });
});
