import { TASK_STATUS_LABELS, type TaskStatus } from '@narua/shared';
import { renderEmail } from '../../lib/emailTemplate';

/** Emails about tasks: clients get updates immediately; the owner hears about new requests. */
export const taskEmails = {
  /** To the owner when a client creates a task. */
  newClientRequest: (clientEmail: string, title: string, kind: string, url: string) => ({
    subject: `New task from ${clientEmail}: "${title}"`,
    ...renderEmail({
      heading: 'A client created a new task',
      paragraphs: [`${clientEmail} asked for: "${title}".`, kind],
      button: { label: 'Open in admin', url },
    }),
  }),

  /** To the owner and admins when a client closes (finishes or cancels) their own task. */
  closedByClient: (clientEmail: string, title: string, url: string) => ({
    subject: `${clientEmail} closed "${title}"`,
    ...renderEmail({
      heading: 'A client closed their task',
      paragraphs: [
        `${clientEmail} marked "${title}" as done. The chat is now read-only and they can add a new task.`,
      ],
      button: { label: 'Open the task', url },
    }),
  }),

  /** To the owner and admins when a client writes in a task's chat. */
  chatFromClient: (clientEmail: string, title: string, preview: string, url: string) => ({
    subject: `New message from ${clientEmail} on "${title}"`,
    ...renderEmail({
      heading: 'New chat message from a client',
      paragraphs: [`${clientEmail} wrote on "${title}":`, preview],
      button: { label: 'Open the task', url },
      note: 'You get at most one of these emails every 15 minutes per task.',
    }),
  }),

  /** To the client when the team writes in their task's chat. */
  chatFromTeam: (title: string, preview: string, url: string) => ({
    subject: `New message on "${title}"`,
    ...renderEmail({
      heading: 'The Narua team sent you a message',
      paragraphs: [`About "${title}":`, preview],
      button: { label: 'Open your dashboard', url },
      note: 'You get at most one of these emails every 15 minutes per task.',
    }),
  }),

  update: (
    title: string,
    body: string,
    status: TaskStatus,
    progress: number,
    url: string,
    attachments = 0,
  ) => ({
    subject: `Update on "${title}"`,
    ...renderEmail({
      heading: `New update: ${title}`,
      paragraphs: [
        body,
        `Status: ${TASK_STATUS_LABELS[status]} · ${progress}% complete`,
        ...(attachments > 0
          ? [`${attachments} file${attachments === 1 ? ' is' : 's are'} attached to this update.`]
          : []),
      ],
      button: { label: 'View project', url },
    }),
  }),

  completed: (title: string, url: string) => ({
    subject: `Done: "${title}"`,
    ...renderEmail({
      heading: 'Your task is complete',
      paragraphs: [
        `"${title}" has been marked as done. Your files and notes are on the project page.`,
      ],
      button: { label: 'View project', url },
    }),
  }),
};
