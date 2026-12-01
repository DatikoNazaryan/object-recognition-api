import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';

// No connection to the developer's database: simulate transaction commit/rollback.
process.env.DATABASE_URL = 'postgresql://test:test@localhost:1/test';
const { default: prisma } = await import('../dist/lib/prisma.js');
const { deleteUser } = await import('../dist/services/auth.service.js');
let state;
let failImages;
let failUser;
beforeEach(() => {
  state = {
    users: [
      { id: 'owner', avatar: '/uploads/avatars/owner.png' },
      { id: 'other', avatar: '/uploads/avatars/other.png' },
    ],
    recognitions: [
      { id: 'one', userId: 'owner', imageUrl: '/uploads/recognitions/one.png' },
      { id: 'two', userId: 'owner', imageUrl: '/uploads/recognitions/two.png' },
      { id: 'no-photo', userId: 'owner', imageUrl: null },
      { id: 'other-photo', userId: 'other', imageUrl: '/uploads/recognitions/other.png' },
    ],
    images: ['/uploads/avatars/owner.png', '/uploads/avatars/other.png',
      '/uploads/recognitions/one.png', '/uploads/recognitions/two.png',
      '/uploads/recognitions/other.png'],
  };
  failImages = false;
  failUser = false;
});
prisma.$transaction = async (work) => {
  const pending = structuredClone(state);
  const tx = {
    user: {
      findUnique: async ({ where }) => {
        const user = pending.users.find((user) => user.id === where.id);
        return user ? { ...user, recognitions: pending.recognitions.filter((r) => r.userId === where.id) } : null;
      },
      delete: async ({ where }) => {
        if (failUser) throw new Error('user delete failed');
        pending.users = pending.users.filter((user) => user.id !== where.id);
        pending.recognitions = pending.recognitions.filter((r) => r.userId !== where.id);
      },
    },
    storedImage: {
      deleteMany: async ({ where }) => {
        if (failImages) throw new Error('image delete failed');
        pending.images = pending.images.filter((path) => !where.path.in.includes(path));
      },
    },
  };
  const result = await work(tx);
  state = pending;
  return result;
};
after(async () => { await prisma.$disconnect(); });

test('account deletion removes its history, recognition images and avatar, preserving other accounts', async () => {
  await deleteUser('owner');
  assert.deepEqual(state.users.map((u) => u.id), ['other']);
  assert.deepEqual(state.recognitions.map((r) => r.id), ['other-photo']);
  assert.deepEqual(state.images, ['/uploads/avatars/other.png', '/uploads/recognitions/other.png']);
});

test('an account without history or avatar can be deleted', async () => {
  state.users.push({ id: 'empty', avatar: null });
  const expected = structuredClone(state);
  expected.users.pop();
  await deleteUser('empty');
  assert.deepEqual(state, expected);
});

test('missing account is rejected without removing data', async () => {
  const original = structuredClone(state);
  await assert.rejects(deleteUser('missing'), /USER_NOT_FOUND/);
  assert.deepEqual(state, original);
});

test('image deletion failure preserves account, history and images', async () => {
  failImages = true;
  const original = structuredClone(state);
  await assert.rejects(deleteUser('owner'), /image delete failed/);
  assert.deepEqual(state, original);
});

test('account deletion failure rolls back image removal', async () => {
  failUser = true;
  const original = structuredClone(state);
  await assert.rejects(deleteUser('owner'), /user delete failed/);
  assert.deepEqual(state, original);
});
