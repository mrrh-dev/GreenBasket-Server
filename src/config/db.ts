import mongoose from 'mongoose';
import { env } from './env.js';

let connection: Promise<typeof mongoose> | null = null;

export function connectDB() {
  connection ??= mongoose
    .connect(env.MONGODB_URI, { dbName: env.MONGODB_DB })
    .catch((error) => {
      connection = null;
      throw error;
    });
  return connection;
}
