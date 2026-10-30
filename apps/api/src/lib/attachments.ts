import { attachmentExtension } from '@narua/shared';

export class InvalidAttachmentError extends Error {}

const startsWith = (buf: Buffer, bytes: number[]) => bytes.every((b, i) => buf[i] === b);
const PDF = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
const ZIP = [0x50, 0x4b, 0x03, 0x04]; // PK.. (also docx, xlsx, pptx)
const ZIP_EMPTY = [0x50, 0x4b, 0x05, 0x06];
const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]; // legacy doc, xls, ppt

/** Content type used when a file is downloaded. Always sent with "Content-Disposition: attachment". */
const CONTENT_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
  zip: 'application/zip',
};

export const contentTypeFor = (extension: string) =>
  CONTENT_TYPES[extension] ?? 'application/octet-stream';

/** Keeps only a safe display name: no paths, no control characters, never empty. */
export function cleanAttachmentName(name: string) {
  const base = name.split(/[\\/]/).pop() ?? '';
  return (base.replace(/[^\p{L}\p{N}._ -]/gu, '_').trim() || 'file').slice(0, 255);
}

/**
 * Checks that a non-image file really is what its extension says, by looking at its first bytes.
 * (A renamed program or script is refused.) Returns the lowercase extension.
 */
export function checkAttachment(fileName: string, content: Buffer): string {
  const ext = attachmentExtension(fileName);
  const bad = () =>
    new InvalidAttachmentError(`${cleanAttachmentName(fileName)} is not a valid .${ext} file.`);
  if (content.length === 0) throw new InvalidAttachmentError('This file is empty.');

  switch (ext) {
    case 'pdf':
      if (!startsWith(content, PDF)) throw bad();
      break;
    case 'zip':
    case 'docx':
    case 'xlsx':
    case 'pptx':
      if (!startsWith(content, ZIP) && !(ext === 'zip' && startsWith(content, ZIP_EMPTY))) {
        throw bad();
      }
      break;
    case 'doc':
    case 'xls':
    case 'ppt':
      if (!startsWith(content, OLE)) throw bad();
      break;
    case 'txt':
    case 'csv':
      // Text has no signature; a file with NUL bytes is binary, not text.
      if (content.subarray(0, 8192).includes(0)) throw bad();
      break;
    default:
      throw new InvalidAttachmentError(`.${ext} files are not accepted.`);
  }
  return ext;
}
