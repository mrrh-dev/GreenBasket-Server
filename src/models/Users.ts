import { Schema, model, type InferSchemaType } from 'mongoose';

export const ROLES = ['customer', 'manager', 'admin'] as const;
export type Role = (typeof ROLES)[number];

// Documents live in BetterAuth's "user" collection. BetterAuth owns credentials and sessions.
const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    emailVerified: { type: Boolean, default: false },
    image: { type: String, default: null },
    photoURL: { type: String, default: '' },
    phone: { type: String, default: '' },
    address: { type: String, default: '' },
    role: { type: String, enum: ROLES, default: 'customer' },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true, collection: 'user' },
);

export type UserDoc = InferSchemaType<typeof userSchema>;
export const User = model('User', userSchema);
