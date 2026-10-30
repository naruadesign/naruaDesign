import { escapeHtml } from './html';

interface EmailContent {
  heading: string;
  paragraphs: string[];
  button?: { label: string; url: string };
  /** Small print under the button, e.g. "This link expires in 24 hours." */
  note?: string;
}

/** Simple, branded email layout. All text is escaped; only the layout is HTML. */
export function renderEmail({ heading, paragraphs, button, note }: EmailContent) {
  const text = [
    heading,
    '',
    ...paragraphs.flatMap((p) => [p, '']),
    ...(button ? [`${button.label}: ${button.url}`, ''] : []),
    ...(note ? [note, ''] : []),
    '— Narua Design · https://naruadesign.com',
  ].join('\n');

  const html = `<!doctype html>
<html><body style="margin:0;padding:24px;background:#f9fafb;font-family:Arial,Helvetica,sans-serif;color:#111827">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center">
    <table role="presentation" width="560" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border:1px solid #e5e7eb;border-radius:12px">
      <tr><td style="padding:32px">
        <p style="margin:0 0 24px;font-size:20px;font-weight:bold">Narua</p>
        <h1 style="margin:0 0 16px;font-size:22px">${escapeHtml(heading)}</h1>
        ${paragraphs.map((p) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#374151">${escapeHtml(p)}</p>`).join('\n        ')}
        ${
          button
            ? `<p style="margin:24px 0"><a href="${escapeHtml(button.url)}" style="display:inline-block;padding:12px 24px;background:#0284c7;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:bold">${escapeHtml(button.label)}</a></p>
        <p style="margin:0 0 16px;font-size:13px;color:#6b7280">Or paste this link into your browser:<br><span style="word-break:break-all">${escapeHtml(button.url)}</span></p>`
            : ''
        }
        ${note ? `<p style="margin:0;font-size:13px;color:#6b7280">${escapeHtml(note)}</p>` : ''}
      </td></tr>
    </table>
    <p style="margin:16px 0 0;font-size:12px;color:#9ca3af">Narua Design · naruadesign.com</p>
  </td></tr></table>
</body></html>`;

  return { html, text };
}
