import { ATTACHMENT_LIMITS, attachmentKind } from '@narua/shared';

/** Value for a file input's `accept`: every extension the app takes. */
export const ATTACHMENT_ACCEPT = [
  ...ATTACHMENT_LIMITS.imageExtensions,
  ...ATTACHMENT_LIMITS.fileExtensions,
]
  .map((ext) => `.${ext}`)
  .join(',');

export const MAX_ATTACHMENT_MB = ATTACHMENT_LIMITS.maxFileBytes / 1024 / 1024;

/**
 * Adds newly chosen files to the list, skipping (and explaining) the ones the server would refuse:
 * wrong type, over the size limit, or beyond `max` files in total.
 */
export function pickFiles(
  current: File[],
  chosen: File[],
  max: number,
): { files: File[]; problems: string[] } {
  const files = [...current];
  const problems: string[] = [];
  for (const file of chosen) {
    if (!attachmentKind(file.name)) problems.push(`${file.name}: this file type is not accepted`);
    else if (file.size > ATTACHMENT_LIMITS.maxFileBytes)
      problems.push(`${file.name}: larger than ${MAX_ATTACHMENT_MB} MB`);
    else if (files.length >= max) problems.push(`${file.name}: at most ${max} attachments`);
    else files.push(file);
  }
  return { files, problems };
}
