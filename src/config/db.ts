import mongoose from 'mongoose';

let connection: Promise<typeof mongoose> | null = null;

export function connectDB() {
  connection ??= mongoose
    .connect(process.env.MONGODB_URI!, {
      dbName: process.env.MONGODB_DB ?? 'grocerybasket',
    })
    .catch((error) => {
      connection = null;
      throw error;
    });
  return connection;
}
