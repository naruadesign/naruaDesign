import { IMAGE_LIMITS } from '@narua/shared';
import type { ErrorRequestHandler } from 'express';
import multer from 'multer';
import { HttpError } from './errors';

/** Image uploads are kept in memory, re-encoded by the image store, and never written raw. */
export const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: IMAGE_LIMITS.maxFileBytes, files: IMAGE_LIMITS.maxFilesPerUpload },
});

/** Turns multer's limit errors into friendly 400s. Add with router.use() after the routes. */
export const uploadErrors: ErrorRequestHandler = (err, _req, _res, next) => {
  if (err instanceof multer.MulterError) {
    const mb = IMAGE_LIMITS.maxFileBytes / 1024 / 1024;
    const message =
      err.code === 'LIMIT_FILE_SIZE'
        ? `Each file must be under ${mb} MB.`
        : err.code === 'LIMIT_FILE_COUNT'
          ? `Upload at most ${IMAGE_LIMITS.maxFilesPerUpload} images at a time.`
          : 'Upload failed. Please try again.';
    return next(new HttpError(400, message));
  }
  next(err);
};
