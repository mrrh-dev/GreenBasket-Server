import express from 'express';
import { connectDB } from './config/db.js';
import { errorHandler } from './middleware/error.js';
import admin from './routes/admin.js';
import assets from './routes/assets.js';
import catalog from './routes/catalog.js';
import customer from './routes/customer.js';
import manager from './routes/manager.js';
import payments from './routes/payments.js';
import profile from './routes/profile.js';

// No CORS setup is needed: the website proxies /api to this server (same origin).
// Auth (/api/auth/*) is handled by BetterAuth inside the Next.js app.
export const app = express();

app.set('trust proxy', 1);
app.get('/', (_req, res) => {
  res.json({ name: 'GreenBasket API', health: '/api/health' });
});
app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});
app.use(async (_req, _res, next) => {
  await connectDB();
  next();
});

// Mounted before the JSON parser: the webhook needs the raw body and uploads a larger limit.
app.use('/api/payments', payments);
app.use('/api', assets);
app.use(express.json());

app.use('/api/me', profile);
app.use('/api/admin', admin);
app.use('/api/manager', manager);
app.use('/api', catalog);
app.use('/api', customer);

app.use('/api', (_req, res) => {
  res.status(404).json({ message: 'Endpoint not found' });
});
app.use(errorHandler);

export default app;
