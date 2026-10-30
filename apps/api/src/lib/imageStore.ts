import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

/** Formats we accept, detected from the file's actual contents (not its name or type header). */
const ALLOWED_FORMATS = new Set(['jpeg', 'png', 'webp', 'gif', 'avif', 'tiff']);
const FULL_MAX_PX = 2560;
const THUMB_MAX_PX = 480;

export type ImageVariant = 'full' | 'thumb';

export class InvalidImageError extends Error {}

/**
 * Stores task images on disk. Every upload is re-encoded with sharp, which:
 * - rejects anything that isn't really an image (whatever its name says),
 * - strips hidden metadata (camera details, GPS location),
 * - fixes phone-photo rotation, shrinks oversized images, and compresses to WebP,
 * - makes a small thumbnail for lists.
 */
export function createImageStore(rootDir: string) {
  const root = path.resolve(rootDir);
  const dirFor = (taskId: string) => path.join(root, 'tasks', taskId);

  return {
    filePath(taskId: string, imageId: string, variant: ImageVariant) {
      return path.join(dirFor(taskId), `${imageId}-${variant}.webp`);
    },

    async save(taskId: string, imageId: string, input: Buffer) {
      let format: string | undefined;
      try {
        // limitInputPixels stops "decompression bombs" (tiny files that expand enormously).
        format = (await sharp(input, { limitInputPixels: 80_000_000 }).metadata()).format;
      } catch {
        throw new InvalidImageError('This file is not a supported image.');
      }
      if (!format || !ALLOWED_FORMATS.has(format)) {
        throw new InvalidImageError('Please upload JPEG, PNG, WebP, GIF, AVIF or TIFF images.');
      }

      const animated = format === 'gif' || format === 'webp';
      const base = () => sharp(input, { animated, limitInputPixels: 80_000_000 }).rotate();
      const full = await base()
        .resize(FULL_MAX_PX, FULL_MAX_PX, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 82 })
        .toBuffer({ resolveWithObject: true });
      const thumb = await sharp(input, { limitInputPixels: 80_000_000 })
        .rotate()
        .resize(THUMB_MAX_PX, THUMB_MAX_PX, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 75 })
        .toBuffer();

      await mkdir(dirFor(taskId), { recursive: true });
      await writeFile(this.filePath(taskId, imageId, 'full'), full.data);
      await writeFile(this.filePath(taskId, imageId, 'thumb'), thumb);
      return {
        width: full.info.width,
        height: full.info.pageHeight ?? full.info.height,
        sizeBytes: full.data.length,
      };
    },

    /** Where a non-image attachment lives. It has no extension; downloads set the type. */
    attachmentPath(taskId: string, fileId: string) {
      return path.join(dirFor(taskId), 'files', fileId);
    },

    async saveFile(taskId: string, fileId: string, content: Buffer) {
      await mkdir(path.join(dirFor(taskId), 'files'), { recursive: true });
      await writeFile(this.attachmentPath(taskId, fileId), content);
    },

    async removeFile(taskId: string, fileId: string) {
      await rm(this.attachmentPath(taskId, fileId), { force: true });
    },

    async remove(taskId: string, imageId: string) {
      await Promise.all(
        (['full', 'thumb'] as const).map((v) =>
          rm(this.filePath(taskId, imageId, v), { force: true }),
        ),
      );
    },

    async removeTask(taskId: string) {
      await rm(dirFor(taskId), { recursive: true, force: true });
    },
  };
}

export type ImageStore = ReturnType<typeof createImageStore>;
