import fs from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import dotenv from 'dotenv';

// Usage: node scripts/migrate-local-to-neon.mjs /private/path/to/destination.env
// Source credentials come from the local .env. Never print either connection.
const sourceEnv = dotenv.parse(await fs.readFile('.env'));
const destinationEnv = dotenv.parse(await fs.readFile(process.argv[2]));
const destinationUrl = new URL(destinationEnv.DATABASE_URL);
if (!destinationUrl.hostname.endsWith('.neon.tech')) throw new Error('Destination must be Neon');
const source = new pg.Client({ connectionString: sourceEnv.DATABASE_URL, connectionTimeoutMillis: 15000 });
const destination = new pg.Client({ connectionString: destinationEnv.DATABASE_URL, connectionTimeoutMillis: 15000 });
try {
  await source.connect();
  await destination.connect();
  await source.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  const users = (await source.query('SELECT * FROM "User"')).rows;
  const recognitions = (await source.query('SELECT * FROM "Recognition"')).rows;
  const storedImages = (await source.query('SELECT * FROM "StoredImage"')).rows;
  const imageMap = new Map(storedImages.map(image => [image.path, image]));
  const referencedPaths = new Set([
    ...users.map(user => user.avatar),
    ...recognitions.map(item => item.imageUrl),
  ].filter(Boolean));
  const missing = [];
  const uploadRoot = path.resolve('uploads');
  const mimeTypes = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.heic': 'image/heic', '.gif': 'image/gif', '.svg': 'image/svg+xml' };
  for (const imagePath of referencedPaths) {
    if (imageMap.has(imagePath)) continue;
    if (!/^\/uploads\/(avatars|recognitions)\/[^/]+$/.test(imagePath)) {
      missing.push(imagePath);
      continue;
    }
    const filePath = path.resolve(`.${imagePath}`);
    if (!filePath.startsWith(`${uploadRoot}${path.sep}`)) throw new Error('Invalid image path');
    try {
      imageMap.set(imagePath, {
        path: imagePath,
        contentType: mimeTypes[path.extname(imagePath).toLowerCase()] || 'image/jpeg',
        data: await fs.readFile(filePath),
      });
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      missing.push(imagePath);
    }
  }

  await destination.query('BEGIN');
  for (const user of users) {
    await destination.query(
      'INSERT INTO "User" ("id", "name", "email", "passwordHash", "avatar", "createdAt", "updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT ("id") DO NOTHING',
      [user.id, user.name, user.email, user.passwordHash, user.avatar, user.createdAt, user.updatedAt],
    );
  }
  for (const item of recognitions) {
    await destination.query(
      'INSERT INTO "Recognition" ("id", "userId", "name", "confidence", "imageUrl", "createdAt") VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT ("id") DO NOTHING',
      [item.id, item.userId, item.name, item.confidence, item.imageUrl, item.createdAt],
    );
  }
  for (const image of imageMap.values()) {
    await destination.query(
      'INSERT INTO "StoredImage" ("path", "contentType", "data") VALUES ($1,$2,$3) ON CONFLICT ("path") DO NOTHING',
      [image.path, image.contentType, image.data],
    );
  }
  // Verify every source record and image exactly, including password hashes.
  for (const [table, key, rows] of [
    ['User', 'id', users], ['Recognition', 'id', recognitions], ['StoredImage', 'path', [...imageMap.values()]],
  ]) {
    for (const original of rows) {
      const actual = (await destination.query(`SELECT * FROM "${table}" WHERE "${key}"=$1`, [original[key]])).rows[0];
      if (!actual) throw new Error(`Missing migrated ${table}`);
      for (const field of Object.keys(original)) {
        const a = original[field], b = actual[field];
        const equal = Buffer.isBuffer(a) ? Buffer.isBuffer(b) && a.equals(b)
          : a instanceof Date ? b instanceof Date && a.getTime() === b.getTime()
          : a === b;
        if (!equal) throw new Error(`Existing destination ${table} differs in ${field}; import rolled back`);
      }
    }
  }
  await destination.query('COMMIT');
  await source.query('COMMIT');
  console.log(JSON.stringify({ users: users.length, recognitions: recognitions.length, images: imageMap.size, missingImageFiles: missing.length, verified: true }));
} catch (error) {
  await Promise.allSettled([source.query('ROLLBACK'), destination.query('ROLLBACK')]);
  console.error('Migration failed:', error.code || error.message);
  process.exitCode = 1;
} finally {
  await Promise.allSettled([source.end(), destination.end()]);
}
