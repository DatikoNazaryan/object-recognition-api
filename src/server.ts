import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import morgan from 'morgan';
import path from 'node:path';

import authRoutes from './routes/auth.routes.js';
import recognitionRoutes from './routes/recognition.routes.js';
import prisma from './lib/prisma.js';

const app = express();
const PORT = Number(process.env.PORT) || 3000;

for (const key of ['DATABASE_URL', 'JWT_SECRET']) {
  if (!process.env[key]) throw new Error(`${key} is required`);
}

app.use(cors());
app.use(express.json());
app.use(morgan('dev'))

app.get('/', (_req, res) => {
  res.json({
    message: 'Object Recognition API is running',
  });
});
app.get('/health', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: 'ok' });
  } catch {
    res.status(503).json({ status: 'unavailable' });
  }
});
app.use('/api/auth', authRoutes,);
app.use('/api/recognitions', recognitionRoutes,);
app.get('/uploads/:category/:filename', async (req, res, next) => {
  try {
    const image = await prisma.storedImage.findUnique({ where: { path: req.path } });
    if (!image) return next();
    res.setHeader('Content-Type', image.contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(Buffer.from(image.data));
  } catch (error) {
    next(error);
  }
});
app.use('/uploads',
  express.static(path.resolve('uploads'),),
);

app.listen(
  PORT,
  '0.0.0.0',
  () => {
    console.log(
      `🚀 Server running on http://0.0.0.0:${PORT}`,
    );
  },
);
