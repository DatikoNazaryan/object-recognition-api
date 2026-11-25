import assert from 'node:assert/strict';
import { after, test } from 'node:test';

// Exercise services without touching the developer's database.
process.env.DATABASE_URL = 'postgresql://test:test@localhost:1/test';
const { default: prisma } = await import('../dist/lib/prisma.js');
const { saveImage, deleteImage } = await import('../dist/services/image-storage.service.js');
const { updateUserAvatar } = await import('../dist/services/auth.service.js');
const { createRecognition, deleteRecognition } = await import('../dist/services/recognition.service.js');

const images = new Map();
prisma.storedImage.create = async ({ data }) => {
  images.set(data.path, data);
  return data;
};
prisma.storedImage.deleteMany = async ({ where }) => ({ count: Number(images.delete(where.path)) });
const user = { id: 'user-1', name: 'Test', email: 'test@example.com', avatar: null };
prisma.user.findUnique = async () => ({ ...user });
prisma.user.update = async ({ data }) => ({ ...user, ...data });
const file = { originalname: 'photo.png', mimetype: 'image/png', buffer: Buffer.from([137, 80, 78, 71]) };

after(async () => { await prisma.$disconnect(); });

test('stores image bytes and MIME type under the existing public URL format', async () => {
  const url = await saveImage('recognitions', file);
  assert.match(url, /^\/uploads\/recognitions\/[\w-]+\.png$/);
  assert.deepEqual(Buffer.from(images.get(url).data), file.buffer);
  assert.equal(images.get(url).contentType, 'image/png');
  await deleteImage(url);
  assert.equal(images.has(url), false);
});

test('avatar replacement returns the updated user and removes the previous image', async () => {
  user.avatar = await saveImage('avatars', file);
  const previous = user.avatar;
  const updated = await updateUserAvatar(user.id, file);
  assert.equal(updated.id, user.id);
  assert.match(updated.avatar, /^\/uploads\/avatars\//);
  assert.equal(images.has(updated.avatar), true);
  assert.equal(images.has(previous), false);
  await deleteImage(updated.avatar);
  user.avatar = null;
});

test('failed avatar update removes the newly stored image', async () => {
  const original = prisma.user.update;
  prisma.user.update = async () => { throw new Error('database write failed'); };
  try {
    await assert.rejects(updateUserAvatar(user.id, file), /database write failed/);
    assert.equal(images.size, 0);
  } finally {
    prisma.user.update = original;
  }
});

test('recognition images survive service reads and are removed when deleted', async () => {
  prisma.recognition.create = async ({ data }) => ({ id: 'recognition-1', ...data });
  const recognition = await createRecognition({ userId: user.id, name: 'Cup', confidence: 95, file });
  assert.equal(images.has(recognition.imageUrl), true);
  prisma.recognition.findFirst = async () => recognition;
  prisma.recognition.delete = async () => recognition;
  assert.equal(await deleteRecognition(recognition.id, user.id), true);
  assert.equal(images.has(recognition.imageUrl), false);
});

test('failed recognition creation removes the newly stored image', async () => {
  prisma.recognition.create = async () => { throw new Error('database write failed'); };
  await assert.rejects(createRecognition({ userId: user.id, name: 'Cup', confidence: 95, file }), /database write failed/);
  assert.equal(images.size, 0);
});
