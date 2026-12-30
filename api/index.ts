import 'dotenv/config';
import { app } from '../src/app.js';

// Vercel serverless entry point: export the Express app as the request handler.
export default app;
