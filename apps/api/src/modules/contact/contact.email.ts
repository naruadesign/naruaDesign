import { listCountries, type ContactData } from '@narua/shared';
import type { MailMessage } from '../../lib/mailer';
import { escapeHtml, singleLine } from '../../lib/html';

/** "Friday, October 23, 2026 at 3:00 PM" in the visitor's own time zone, plus the same moment in UTC. */
export function describePreferredTime(preferredAt: string, timeZone: string) {
  const at = new Date(preferredAt);
  const local = new Intl.DateTimeFormat('en-US', {
    dateStyle: 'full',
    timeStyle: 'short',
    timeZone,
  }).format(at);
  const utc = new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  }).format(at);
  return { local: `${local} (${timeZone})`, utc: `${utc} UTC` };
}

/** The notification sent to the Narua inbox. Reply-To is the visitor, so "Reply" just works. */
export function contactNotification(data: ContactData, inbox: string): MailMessage {
  const name = singleLine(data.name);
  const country = listCountries().find((c) => c.code === data.country)?.name ?? data.country;
  const when = describePreferredTime(data.preferredAt, data.timeZone);

  return {
    to: inbox,
    replyTo: `"${name.replace(/"/g, '')}" <${data.email}>`,
    subject: `New call request from ${name}`,
    text: [
      `From: ${name} <${data.email}>`,
      `Phone: ${data.phoneE164}`,
      `Country: ${country}`,
      `Preferred time: ${when.local}`,
      `In UTC: ${when.utc}`,
      '',
      data.message,
    ].join('\n'),
    html: `
      <p><strong>From:</strong> ${escapeHtml(name)} &lt;${escapeHtml(data.email)}&gt;</p>
      <p><strong>Phone:</strong> ${escapeHtml(data.phoneE164)}</p>
      <p><strong>Country:</strong> ${escapeHtml(country)}</p>
      <p><strong>Preferred time:</strong> ${escapeHtml(when.local)}<br>
         <strong>In UTC:</strong> ${escapeHtml(when.utc)}</p>
      <hr>
      <p style="white-space:pre-wrap">${escapeHtml(data.message)}</p>
    `,
  };
}
