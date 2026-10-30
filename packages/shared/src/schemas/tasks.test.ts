import { describe, expect, it } from 'vitest';
import {
  ATTACHMENT_LIMITS,
  attachmentKind,
  IMAGE_LIMITS,
  MAX_UPLOAD_BYTES,
  clientTaskSchema,
  TASK_PRIORITIES,
  TASK_TEMPLATE_HTML,
  TASK_TYPES,
} from './tasks';

const valid = {
  title: '  New logo ',
  taskType: 'digital_design',
  priority: 'high',
  description: ' Round and friendly ',
  contentHtml: TASK_TEMPLATE_HTML,
};

describe('clientTaskSchema', () => {
  it('accepts a complete task and trims the text', () => {
    const parsed = clientTaskSchema.parse(valid);
    expect(parsed.title).toBe('New logo');
    expect(parsed.description).toBe('Round and friendly');
  });

  it('requires project name, task type, priority and summary', () => {
    const result = clientTaskSchema.safeParse({ contentHtml: '' });
    expect(result.success).toBe(false);
    const fields = result.error?.issues.map((i) => i.path[0]);
    expect(fields).toEqual(
      expect.arrayContaining(['title', 'taskType', 'priority', 'description']),
    );
    expect(clientTaskSchema.safeParse({ ...valid, title: '  ' }).success).toBe(false);
    expect(clientTaskSchema.safeParse({ ...valid, description: '' }).success).toBe(false);
  });

  it('only accepts the listed task types and priorities', () => {
    expect(TASK_TYPES).toHaveLength(5);
    expect(TASK_PRIORITIES).toEqual(['blocker', 'critical', 'high', 'medium', 'low']);
    expect(clientTaskSchema.safeParse({ ...valid, taskType: 'painting' }).success).toBe(false);
    expect(clientTaskSchema.safeParse({ ...valid, priority: 'urgent' }).success).toBe(false);
  });
});

describe('attachmentKind', () => {
  it('sorts files into images, other files, or refused', () => {
    expect(attachmentKind('photo.JPG')).toBe('image');
    expect(attachmentKind('brief.pdf')).toBe('file');
    expect(attachmentKind('source.zip')).toBe('file');
    expect(attachmentKind('notes.csv')).toBe('file');
    expect(attachmentKind('setup.exe')).toBeNull();
    expect(attachmentKind('script.js')).toBeNull();
    expect(attachmentKind('noextension')).toBeNull();
    expect(attachmentKind('evil.pdf.exe')).toBeNull();
  });
});

describe('upload size limit', () => {
  it('is 2 MB for attachments and images alike', () => {
    expect(MAX_UPLOAD_BYTES).toBe(2 * 1024 * 1024);
    expect(ATTACHMENT_LIMITS.maxFileBytes).toBe(MAX_UPLOAD_BYTES);
    expect(IMAGE_LIMITS.maxFileBytes).toBe(MAX_UPLOAD_BYTES);
  });
});
