import { TRIAL_DAYS } from '@narua/shared';
import { renderEmail } from '../../lib/emailTemplate';

const dateTime = (d: Date) =>
  `${d.toLocaleString('en-US', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'UTC',
  })} UTC`;

/** Emails about the in-app free trial and the deactivation that follows an unused account. */
export const trialMessages = {
  started: (endsAt: Date, dashboardUrl: string) => ({
    subject: `Your ${TRIAL_DAYS}-day Narua free trial has started`,
    ...renderEmail({
      heading: 'Your free trial has started',
      paragraphs: [
        `You have full access until ${dateTime(endsAt)}. No card is needed and nothing is charged.`,
        'Before it ends, choose a paid plan from your dashboard to keep going.',
      ],
      button: { label: 'Go to your dashboard', url: dashboardUrl },
    }),
  }),

  ended: (deactivateAt: Date, plansUrl: string) => ({
    subject: 'Your Narua free trial has ended',
    ...renderEmail({
      heading: 'Your free trial has ended',
      paragraphs: [
        'Thanks for trying Narua. Your tasks are saved, and a paid plan brings them straight back.',
        `If you don't switch to a paid plan before ${dateTime(deactivateAt)}, your account will be deactivated.`,
      ],
      button: { label: 'Choose a plan', url: plansUrl },
    }),
  }),

  deactivationWarning: (deactivateAt: Date, plansUrl: string) => ({
    subject: 'Your Narua account will be deactivated soon',
    ...renderEmail({
      heading: 'Your account will be deactivated in about a week',
      paragraphs: [
        `You used your free trial and haven't chosen a paid plan. On ${dateTime(deactivateAt)} your account will be deactivated.`,
        'Choose a plan before then to keep using Narua.',
      ],
      button: { label: 'Choose a plan', url: plansUrl },
    }),
  }),

  deactivated: (contactEmail: string) => ({
    subject: 'Your Narua account has been deactivated',
    ...renderEmail({
      heading: 'Your account is deactivated',
      paragraphs: [
        "Your free trial ended and you didn't choose a paid plan, so we deactivated your account. Your data has not been deleted.",
        `To reactivate it, contact ${contactEmail}.`,
      ],
    }),
  }),
};
