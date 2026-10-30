import { describe, expect, it } from 'vitest';
import { contactSchema, isTimeZone } from './contact';

const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
const call = { country: 'IN', timeZone: 'Asia/Kolkata', preferredAt: inDays(3) };

describe('contactSchema', () => {
  it('accepts a valid message and trims fields', () => {
    const result = contactSchema.parse({
      name: '  Ada ',
      email: 'ada@example.com',
      phoneCountry: 'US',
      phone: '949-232-9897',
      ...call,
      message: 'Hello, I need a new logo.',
    });
    expect(result).toEqual({
      name: 'Ada',
      email: 'ada@example.com',
      phoneCountry: 'US',
      phone: '949-232-9897',
      phoneE164: '+19492329897',
      ...call,
      message: 'Hello, I need a new logo.',
    });
  });

  it('rejects an invalid email and a short message', () => {
    const result = contactSchema.safeParse({ name: 'Ada', email: 'nope', message: 'hi' });
    expect(result.success).toBe(false);
  });

  it('rejects a missing or invalid phone number', () => {
    const base = {
      name: 'Ada',
      email: 'ada@example.com',
      phoneCountry: 'US',
      ...call,
      message: 'Hello, I need a new logo.',
    };
    for (const phone of ['', '123']) {
      const result = contactSchema.safeParse({ ...base, phone });
      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.path).toEqual(['phone']);
    }
  });
});

describe('contactSchema: call request', () => {
  const base = {
    name: 'Ada',
    email: 'ada@example.com',
    phoneCountry: 'US',
    phone: '949-232-9897',
    message: 'Hello, I need a new logo.',
    ...call,
  };
  const issues = (over: object) => {
    const result = contactSchema.safeParse({ ...base, ...over });
    return result.success ? [] : result.error.issues.map((i) => [i.path[0], i.message]);
  };

  it('has no subject any more', () => {
    expect(Object.keys(contactSchema.parse({ ...base, subject: 'old' }))).not.toContain('subject');
  });

  it('needs a country, a real time zone and a date and time', () => {
    expect(issues({ country: '' })).toEqual([['country', 'Please choose your country']]);
    expect(issues({ timeZone: 'Mars/Olympus' })[0]).toEqual([
      'timeZone',
      'We could not read your time zone',
    ]);
    expect(issues({ preferredAt: '' })[0]?.[0]).toBe('preferredAt');
    expect(issues({ preferredAt: 'next tuesday' })[0]?.[0]).toBe('preferredAt');
  });

  it('only accepts a time in the future, within a year', () => {
    expect(issues({ preferredAt: inDays(-1) })).toEqual([
      ['preferredAt', 'Please choose a time in the future'],
    ]);
    expect(issues({ preferredAt: inDays(400) })).toEqual([
      ['preferredAt', 'Please choose a time within the next year'],
    ]);
    expect(issues({ preferredAt: inDays(364) })).toEqual([]);
  });

  it('recognises IANA time zones', () => {
    expect(isTimeZone('Asia/Kolkata')).toBe(true);
    expect(isTimeZone('America/New_York')).toBe(true);
    expect(isTimeZone('UTC')).toBe(true);
    expect(isTimeZone('Mars/Olympus')).toBe(false);
  });
});
