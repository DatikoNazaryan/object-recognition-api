import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import prisma from '../lib/prisma.js';

export const saveImage = async (
  category: 'avatars' | 'recognitions',
  file: Express.Multer.File,
): Promise<string> => {
  const extension = path.extname(file.originalname) || '.jpg';
  const imagePath = `/uploads/${category}/${crypto.randomUUID()}${extension}`;
  await prisma.storedImage.create({
    data: { path: imagePath, contentType: file.mimetype, data: new Uint8Array(file.buffer) },
  });
  return imagePath;
};

export const deleteImage = async (imagePath: string): Promise<void> => {
  if (!/^\/uploads\/(avatars|recognitions)\/[^/]+$/.test(imagePath)) return;
  const result = await prisma.storedImage.deleteMany({ where: { path: imagePath } });
  if (result.count > 0) return;

  await deleteLocalImage(imagePath);
};

export const deleteLocalImage = async (imagePath: string): Promise<void> => {
  if (!/^\/uploads\/(avatars|recognitions)\/[^/]+$/.test(imagePath)) return;
  // Existing local uploads continue to work during local development.
  const root = path.resolve('uploads');
  const filePath = path.resolve(`.${imagePath}`);
  if (!filePath.startsWith(`${root}${path.sep}`)) return;
  try {
    await fs.unlink(filePath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
};
