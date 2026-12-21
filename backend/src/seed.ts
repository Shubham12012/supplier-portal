import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { connectDB } from './_config/db.js';
import { User } from './models/User.js';

dotenv.config();

const DEFAULT_PASSWORD = process.env.SEED_PASSWORD || 'Password123!';

async function seed(): Promise<void> {
  await connectDB();

  const passwordHash = await bcrypt.hash(DEFAULT_PASSWORD, 10);

  const users = [
    {
      name: 'Alice Buyer',
      email: 'buyer@portal.example',
      passwordHash,
      role: 'buyer' as const,
    },
    {
      name: 'Marcus Manager',
      email: 'manager@portal.example',
      passwordHash,
      role: 'manager' as const,
    },
  ];

  for (const user of users) {
    await User.updateOne(
      { email: user.email },
      { $setOnInsert: user },
      { upsert: true },
    );
    console.log(`Seeded (or already exists): ${user.email} (${user.role})`);
  }

  await mongoose.disconnect();
  console.log('Seed complete');
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
