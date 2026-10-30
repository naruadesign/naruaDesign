import { z } from 'zod';
import { isCountryCode, toE164 } from '../phone';

/** Bump this when the Terms or Privacy Policy change; users accept a specific version. */
export const TERMS_VERSION = '2026-10-04';

export const PASSWORD_MIN_LENGTH = 8;
/** Upper bound stops attackers sending megabyte passwords to burn CPU in the hasher. */
export const PASSWORD_MAX_LENGTH = 128;

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email('Please enter a valid email address'));

/** The rules a new password must satisfy. The API enforces them; the forms show them live. */
export const PASSWORD_RULES: { id: string; label: string; test: (password: string) => boolean }[] =
  [
    {
      id: 'length',
      label: `At least ${PASSWORD_MIN_LENGTH} characters`,
      test: (p) => p.length >= PASSWORD_MIN_LENGTH,
    },
    { id: 'capital', label: 'One capital letter', test: (p) => /\p{Lu}/u.test(p) },
    { id: 'number', label: 'One number', test: (p) => /\p{N}/u.test(p) },
  ];

export const passwordSchema = z
  .string()
  .max(PASSWORD_MAX_LENGTH, `Use at most ${PASSWORD_MAX_LENGTH} characters`)
  .superRefine((password, ctx) => {
    const missing = PASSWORD_RULES.filter((rule) => !rule.test(password));
    if (missing.length > 0) {
      ctx.addIssue({
        code: 'custom',
        message: `Your password needs: ${missing.map((r) => r.label.toLowerCase()).join(', ')}`,
      });
    }
  });

/** Login only checks presence; the strength rules apply when a password is created. */
const currentPasswordSchema = z
  .string()
  .min(1, 'Please enter your password')
  .max(PASSWORD_MAX_LENGTH);

const tokenSchema = z.string().trim().min(20, 'This link is invalid').max(200);

const phoneFields = {
  phoneCountry: z.string().refine(isCountryCode, 'Please choose a country'),
  phone: z.string().trim().min(1, 'Please enter your phone number').max(30),
};

/** Adds a phoneE164 field, or a "phone" error if the number isn't valid for the country. */
function withPhone<T extends { phoneCountry: string; phone: string }>(
  data: T,
  ctx: z.RefinementCtx,
) {
  const phoneE164 = toE164(data.phoneCountry, data.phone);
  if (!phoneE164) {
    ctx.addIssue({
      code: 'custom',
      path: ['phone'],
      message: 'Please enter a valid phone number for the selected country',
    });
    return z.NEVER;
  }
  return { ...data, phoneE164 };
}

export const registerSchema = z
  .object({
    email: emailSchema,
    ...phoneFields,
    password: passwordSchema,
    acceptTerms: z.literal(true, 'Please accept the Terms and Privacy Policy'),
  })
  .transform(withPhone);

export const loginSchema = z.object({
  email: emailSchema,
  password: currentPasswordSchema,
  remember: z.boolean().default(false),
});

export const emailOnlySchema = z.object({ email: emailSchema });

export const tokenOnlySchema = z.object({ token: tokenSchema });

export const resetPasswordSchema = z.object({ token: tokenSchema, password: passwordSchema });

export const updateProfileSchema = z.object(phoneFields).transform(withPhone);

export const changePasswordSchema = z.object({
  currentPassword: currentPasswordSchema,
  newPassword: passwordSchema,
});

export const changeEmailSchema = z.object({
  newEmail: emailSchema,
  password: currentPasswordSchema,
});

export const deleteAccountSchema = z.object({ password: currentPasswordSchema });

export type RegisterInput = z.input<typeof registerSchema>;
export type LoginInput = z.input<typeof loginSchema>;
