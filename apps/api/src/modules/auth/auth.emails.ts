import type { MailMessage } from '../../lib/mailer';
import { renderEmail } from '../../lib/emailTemplate';

/** Every account email in one place, so wording is easy to review and change. */

const NOT_YOU = "If you didn't request this, you can ignore this email.";

export const authEmails = {
  verifyEmail: (to: string, url: string): MailMessage => ({
    to,
    subject: 'Activate your Narua account',
    ...renderEmail({
      heading: 'Activate your account',
      paragraphs: ['Thanks for signing up! Confirm your email address to activate your account.'],
      button: { label: 'Activate account', url },
      note: `This link expires in 24 hours. ${NOT_YOU}`,
    }),
  }),

  alreadyRegistered: (to: string, loginUrl: string, resetUrl: string): MailMessage => ({
    to,
    subject: 'You already have a Narua account',
    ...renderEmail({
      heading: 'You already have an account',
      paragraphs: [
        'Someone tried to create a Narua account with this email address, but one already exists.',
        `If that was you, sign in instead. Forgot your password? Reset it here: ${resetUrl}`,
      ],
      button: { label: 'Sign in', url: loginUrl },
      note: NOT_YOU,
    }),
  }),

  welcome: (to: string, dashboardUrl: string): MailMessage => ({
    to,
    subject: 'Welcome to Narua',
    ...renderEmail({
      heading: 'Your account is active',
      paragraphs: ['Your email is confirmed and your account is ready. Welcome aboard!'],
      button: { label: 'Go to your dashboard', url: dashboardUrl },
    }),
  }),

  resetPassword: (to: string, url: string): MailMessage => ({
    to,
    subject: 'Reset your Narua password',
    ...renderEmail({
      heading: 'Reset your password',
      paragraphs: ['We received a request to reset your password. Choose a new one below.'],
      button: { label: 'Reset password', url },
      note: `This link expires in 1 hour. ${NOT_YOU}`,
    }),
  }),

  passwordChanged: (to: string, resetUrl: string): MailMessage => ({
    to,
    subject: 'Your Narua password was changed',
    ...renderEmail({
      heading: 'Your password was changed',
      paragraphs: [
        'The password for your Narua account was just changed, and other devices were signed out.',
        `If this wasn't you, reset your password immediately: ${resetUrl} — and contact info@naruadesign.com.`,
      ],
    }),
  }),

  confirmEmailChange: (to: string, url: string): MailMessage => ({
    to,
    subject: 'Confirm your new email address',
    ...renderEmail({
      heading: 'Confirm your new email',
      paragraphs: ['Confirm this address to make it the new sign-in email for your Narua account.'],
      button: { label: 'Confirm email', url },
      note: `This link expires in 24 hours. ${NOT_YOU}`,
    }),
  }),

  emailChangeRequested: (to: string, newEmail: string): MailMessage => ({
    to,
    subject: 'Email change requested on your Narua account',
    ...renderEmail({
      heading: 'Email change requested',
      paragraphs: [
        `A request was made to change your Narua sign-in email to ${newEmail}. It takes effect once the new address is confirmed.`,
        "If this wasn't you, change your password now and contact info@naruadesign.com.",
      ],
    }),
  }),

  accountDeleted: (to: string): MailMessage => ({
    to,
    subject: 'Your Narua account was deleted',
    ...renderEmail({
      heading: 'Your account was deleted',
      paragraphs: [
        'Your Narua account and its personal data have been deleted, as you requested.',
        "We're sorry to see you go. You're welcome back any time.",
      ],
    }),
  }),
};
