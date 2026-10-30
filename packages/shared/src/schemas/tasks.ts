import { z } from 'zod';

export const TASK_STATUSES = ['requested', 'in_progress', 'in_review', 'on_hold', 'done'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  requested: 'Requested',
  in_progress: 'In progress',
  in_review: 'In review',
  on_hold: 'On hold',
  done: 'Done',
};

/** The most any single uploaded file may weigh (owner decision: 2 MB). Enforced by the API too. */
export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;

export const TASK_TYPES = [
  'digital_design',
  'experience_design',
  'component_development',
  'web_development',
  'others',
] as const;
export type TaskType = (typeof TASK_TYPES)[number];

export const TASK_TYPE_LABELS: Record<TaskType, string> = {
  digital_design: 'Digital Design',
  experience_design: 'Experience Design',
  component_development: 'Component Development',
  web_development: 'Web Development',
  others: 'Others',
};

/** Most urgent first. */
export const TASK_PRIORITIES = ['blocker', 'critical', 'high', 'medium', 'low'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const TASK_PRIORITY_LABELS: Record<TaskPriority, string> = {
  blocker: 'Blocker',
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

/**
 * Attachment rules (also enforced by the API, which checks the file's real contents).
 * Images are re-encoded and shown in a gallery; everything else is downloaded as-is.
 */
export const ATTACHMENT_LIMITS = {
  maxFileBytes: MAX_UPLOAD_BYTES,
  maxFilesPerUpload: 10,
  maxFilesPerTask: 50,
  imageExtensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'tif', 'tiff'],
  fileExtensions: ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv', 'zip'],
} as const;

export function attachmentExtension(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot < 0 ? '' : fileName.slice(dot + 1).toLowerCase();
}

/** 'image' | 'file', or null if the file type is not accepted. Looks at the file name only. */
export function attachmentKind(fileName: string): 'image' | 'file' | null {
  const ext = attachmentExtension(fileName);
  if ((ATTACHMENT_LIMITS.imageExtensions as readonly string[]).includes(ext)) return 'image';
  if ((ATTACHMENT_LIMITS.fileExtensions as readonly string[]).includes(ext)) return 'file';
  return null;
}

/** The text area's starting content for a new client task. Real, editable headings. */
export const TASK_TEMPLATE_HTML =
  '<h3>Provide detailed description</h3><p></p>' +
  '<h3>Any useful links I can refer</h3><p></p>' +
  '<h3>Key Notes</h3><p></p>';

/** Image upload limits (also enforced by the API). */
export const IMAGE_LIMITS = {
  maxFileBytes: MAX_UPLOAD_BYTES,
  maxFilesPerUpload: 10,
  maxImagesPerTask: 50,
  acceptedTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/tiff'],
} as const;

/** Rich-text HTML is sanitized on the server; this only caps the size. */
const MAX_CONTENT_HTML = 200_000;

export const taskSchema = z.object({
  title: z.string().trim().min(1, 'Please enter a title').max(200),
  description: z.string().trim().max(2000).default(''),
  contentHtml: z.string().max(MAX_CONTENT_HTML, 'Content is too long').default(''),
  status: z.enum(TASK_STATUSES).default('requested'),
  progress: z.coerce.number().int().min(0).max(100).default(0),
  /** "YYYY-MM-DD", or empty for no due date. */
  dueDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a valid date')
    .or(z.literal(''))
    .nullable()
    .optional()
    .transform((v) => v || null),
});

/** A chat message on a task (plain text). */
export const taskMessageSchema = z.object({
  body: z
    .string()
    .trim()
    .min(1, 'Please write a message')
    .max(2000, 'Please keep it under 2000 characters'),
});

/** What an admin may change on a client's task: only its progress. The client's text is never edited. */
export const taskProgressSchema = taskSchema.pick({ status: true, progress: true, dueDate: true });

/** What a client may fill in when they ask for new work. Status and progress stay with admins. */
export const clientTaskSchema = z.object({
  /** Shown to the client as "Project Name". */
  title: z.string().trim().min(1, 'Please enter a project name').max(200),
  taskType: z.enum(TASK_TYPES, 'Please choose a task type'),
  priority: z.enum(TASK_PRIORITIES, 'Please choose a priority'),
  /** Shown to the client as "Summary". */
  description: z.string().trim().min(1, 'Please enter a summary').max(2000),
  contentHtml: taskSchema.shape.contentHtml,
});

const linkSchema = z.object({
  label: z.string().trim().min(1).max(100),
  url: z
    .url({ protocol: /^https?$/, error: 'Links must start with http:// or https://' })
    .max(2000),
});

export const taskUpdateSchema = z.object({
  body: z.string().trim().min(1, 'Please write an update').max(5000),
  links: z.array(linkSchema).max(10).default([]),
  /** Internal notes are only visible to admins and never emailed to the client. */
  internal: z.boolean().default(false),
});

export type TaskInput = z.input<typeof taskSchema>;
export type ClientTaskInput = z.input<typeof clientTaskSchema>;
export type TaskUpdateInput = z.input<typeof taskUpdateSchema>;
