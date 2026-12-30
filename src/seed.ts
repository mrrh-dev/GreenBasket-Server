import 'dotenv/config';
import { randomBytes, scrypt as scryptCallback } from 'node:crypto';
import mongoose from 'mongoose';
import { connectDB } from './config/db.js';
import { Category } from './models/Category.js';
import { ROLES, type Role } from './models/Users.js';

const CATEGORIES = [
  { name: 'Vegetables', image: '/categories/vegetables.webp' },
  { name: 'Fruits', image: '/categories/fruits.webp' },
  { name: 'Dairy & Eggs', image: '/categories/dairy-eggs.webp' },
  { name: 'Meat & Fish', image: '/categories/meat-fish.webp' },
  { name: 'Rice & Grains', image: '/categories/rice-grains.webp' },
  { name: 'Spices', image: '/categories/spices.webp' },
  { name: 'Beverages', image: '/categories/beverages.webp' },
  { name: 'Snacks', image: '/categories/snacks.webp' },
];

const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
if (!ADMIN_EMAIL || !ADMIN_PASSWORD || ADMIN_PASSWORD.length < 8) {
  throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (8+ characters) in .env first');
}

/** Matches BetterAuth's default scrypt password hash (`salt:key`, both hex). */
function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  return new Promise<string>((resolve, reject) => {
    scryptCallback(
      password.normalize('NFKC'),
      salt,
      64,
      { N: 16384, r: 16, p: 1, maxmem: 128 * 16384 * 16 * 2 },
      (error, key) => {
        if (error) reject(error);
        else resolve(`${salt}:${key.toString('hex')}`);
      },
    );
  });
}

await connectDB();
const db = mongoose.connection.db;
if (!db) throw new Error('Database connection is not ready');

const users = db.collection('user');
const accounts = db.collection('account');

// One-time move from the old Express auth collection (bcrypt passwords, snake-free `users`)
// to BetterAuth's `user` collection, keeping the same _id so carts, orders and stores stay linked.
// Old passwords are not carried over: users choose a new one with "Forgot password".
const hasLegacy = await db.listCollections({ name: 'users' }, { nameOnly: true }).toArray();
if (hasLegacy.length) {
  const legacy = db.collection('users');
  const legacyUsers = await legacy.find({}).toArray();
  for (const doc of legacyUsers) {
    const email = String(doc.email ?? '')
      .trim()
      .toLowerCase();
    if (!email) continue;
    const now = new Date();
    const role: Role = ROLES.includes(doc.role) ? doc.role : 'customer';
    await users.updateOne(
      { _id: doc._id },
      {
        $set: {
          name: String(doc.name ?? email),
          email,
          emailVerified: true,
          image: typeof doc.image === 'string' ? doc.image : null,
          photoURL: typeof doc.photoURL === 'string' ? doc.photoURL : '',
          phone: typeof doc.phone === 'string' ? doc.phone : '',
          address: typeof doc.address === 'string' ? doc.address : '',
          role,
          isActive: doc.isActive !== false,
          createdAt: doc.createdAt instanceof Date ? doc.createdAt : now,
          updatedAt: doc.updatedAt instanceof Date ? doc.updatedAt : now,
        },
      },
      { upsert: true },
    );
    // Keep existing Google sign-ins linked to the same account.
    if (typeof doc.googleId === 'string' && doc.googleId) {
      await accounts.updateOne(
        { userId: doc._id, providerId: 'google' },
        {
          $setOnInsert: {
            _id: new mongoose.Types.ObjectId(),
            accountId: doc.googleId,
            createdAt: now,
            updatedAt: now,
          },
        },
        { upsert: true },
      );
    }
  }
  await legacy.drop();
  console.log(`Moved ${legacyUsers.length} user(s) to the BetterAuth user collection`);
}

// Seeded admin: BetterAuth stores the password in a separate "credential" account document.
const adminEmail = ADMIN_EMAIL.trim().toLowerCase();
const now = new Date();
let admin = await users.findOne({ email: adminEmail });
if (admin) {
  await users.updateOne(
    { _id: admin._id },
    {
      $set: {
        name: 'GreenBasket Admin',
        emailVerified: true,
        role: 'admin',
        isActive: true,
        updatedAt: now,
      },
    },
  );
} else {
  const _id = new mongoose.Types.ObjectId();
  await users.insertOne({
    _id,
    name: 'GreenBasket Admin',
    email: adminEmail,
    emailVerified: true,
    image: null,
    photoURL: '',
    phone: '',
    address: '',
    role: 'admin',
    isActive: true,
    createdAt: now,
    updatedAt: now,
  });
  admin = { _id };
}

const adminId = admin._id as mongoose.Types.ObjectId;
await accounts.updateOne(
  { userId: adminId, providerId: 'credential' },
  {
    $set: {
      accountId: adminId.toHexString(),
      password: await hashPassword(ADMIN_PASSWORD),
      updatedAt: now,
    },
    $setOnInsert: { _id: new mongoose.Types.ObjectId(), createdAt: now },
  },
  { upsert: true },
);

for (const { name, image } of CATEGORIES) {
  const category = await Category.findOne({ name });
  if (!category) {
    await Category.create({ name, image });
  } else if (!category.image) {
    await Category.updateOne({ _id: category._id }, { image });
  }
}

console.log('Admin account and categories are ready');
await mongoose.disconnect();
