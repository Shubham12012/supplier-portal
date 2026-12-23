import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { connectDB } from './_config/db.js';
import { Part } from './models/Part.js';
import { Supplier, SupplierState } from './models/Supplier.js';
import { User } from './models/User.js';

dotenv.config();

const DEFAULT_PASSWORD = process.env.SEED_PASSWORD || 'Password123!';

async function seed(): Promise<void> {
  await connectDB();

  const passwordHash = await bcrypt.hash(DEFAULT_PASSWORD, 10);

  // 1. Manufacturer-side users
  const internalUsers = [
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

  for (const user of internalUsers) {
    await User.updateOne(
      { email: user.email },
      { $setOnInsert: user },
      { upsert: true },
    );
    console.log(`Seeded (or already exists): ${user.email} (${user.role})`);
  }

  // 2. Four suppliers (one in each state) + one login user per supplier
  const suppliers: {
    name: string;
    country: string;
    state: SupplierState;
    code?: string;
    userName: string;
    userEmail: string;
  }[] = [
    {
      name: 'Apex Precision Parts',
      country: 'Germany',
      state: 'Candidate',
      userName: 'Elena Vance',
      userEmail: 'supplier.candidate@apex.example',
    },
    {
      name: 'Kuroda Automotive',
      country: 'Japan',
      state: 'Approved',
      code: 'SUP-JP-001',
      userName: 'Kenji Sato',
      userEmail: 'supplier.approved@kuroda.example',
    },
    {
      name: 'Bharat Forgeworks',
      country: 'India',
      state: 'Active',
      code: 'SUP-IN-002',
      userName: 'Priya Nair',
      userEmail: 'supplier.active@bharat.example',
    },
    {
      name: 'Nordic Castings AB',
      country: 'Sweden',
      state: 'Blocked',
      code: 'SUP-SE-003',
      userName: 'Anders Holm',
      userEmail: 'supplier.blocked@nordic.example',
    },
  ];

  for (const item of suppliers) {
    const supplier = await Supplier.findOneAndUpdate(
      { name: item.name },
      {
        $setOnInsert: {
          name: item.name,
          country: item.country,
          state: item.state,
          code: item.code,
        },
      },
      { upsert: true, new: true },
    );

    await User.updateOne(
      { email: item.userEmail },
      {
        $setOnInsert: {
          name: item.userName,
          email: item.userEmail,
          passwordHash,
          role: 'supplier',
          supplierId: supplier._id,
        },
      },
      { upsert: true },
    );
    console.log(`Seeded (or already exists): ${item.userEmail} (supplier - ${item.state})`);
  }

  // 3. One seeded part (real glTF model file will be added in C3)
  const part = {
    partNumber: 'BRK-2040-REV-A',
    name: 'Front Brake Caliper Housing',
    description: 'Cast aluminum brake caliper assembly for the RFQ demo.',
    modelUrl: '/models/part.glb',
  };

  await Part.updateOne(
    { partNumber: part.partNumber },
    { $setOnInsert: part },
    { upsert: true },
  );
  console.log(`Seeded (or already exists): ${part.partNumber}`);

  await mongoose.disconnect();
  console.log('Seed complete');
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
