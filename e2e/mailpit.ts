/** Reads emails the app sent during the test from Mailpit (http://localhost:8025). */
const MAILPIT = 'http://localhost:8025/api/v1';

export async function latestLinkTo(
  email: string,
  subjectIncludes: string,
  pattern: RegExp = /https?:\/\/\S+token=[A-Za-z0-9_-]+/,
): Promise<string> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const res = await fetch(`${MAILPIT}/search?query=${encodeURIComponent(`to:${email}`)}`);
    const { messages } = (await res.json()) as { messages: { ID: string; Subject: string }[] };
    const match = messages.find((m) => m.Subject.includes(subjectIncludes));
    if (match) {
      const message = (await (await fetch(`${MAILPIT}/message/${match.ID}`)).json()) as {
        Text: string;
      };
      const link = message.Text.match(pattern)?.[0];
      if (link) return link;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`No "${subjectIncludes}" email for ${email}`);
}
