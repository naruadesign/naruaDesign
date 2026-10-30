import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, describe, expect, it } from 'vitest';
import { createImageStore, InvalidImageError } from './imageStore';

const dir = await mkdtemp(path.join(tmpdir(), 'narua-images-'));
const store = createImageStore(dir);
afterAll(() => rm(dir, { recursive: true, force: true }));

const png = (w: number, h: number) =>
  sharp({ create: { width: w, height: h, channels: 3, background: '#8C6C66' } })
    .withMetadata({ exif: { IFD0: { Copyright: 'secret-gps-data' } } })
    .png()
    .toBuffer();

describe('imageStore', () => {
  it('shrinks large images, makes a thumbnail, and strips metadata', async () => {
    const result = await store.save('task1', 'img1', await png(4000, 2000));
    expect(result).toMatchObject({ width: 2560, height: 1280 });

    const full = await sharp(store.filePath('task1', 'img1', 'full')).metadata();
    expect(full.format).toBe('webp');
    expect(full.exif).toBeUndefined();
    const thumb = await sharp(store.filePath('task1', 'img1', 'thumb')).metadata();
    expect(thumb.width).toBe(480);
  });

  it('rejects files that are not images, whatever they are called', async () => {
    await expect(
      store.save('task1', 'bad', Buffer.from('<script>alert(1)</script>')),
    ).rejects.toBeInstanceOf(InvalidImageError);
  });

  it('removes all files of a task', async () => {
    await store.save('task2', 'img', await png(10, 10));
    await store.removeTask('task2');
    expect(existsSync(store.filePath('task2', 'img', 'full'))).toBe(false);
  });
});
