import dotenv from 'dotenv';
import express from 'express';
import { connectDB } from './_config/db.js';
import auditRoutes from './routes/audit.routes.js';
import authRoutes from './routes/auth.routes.js';
import supplierRoutes from './routes/supplier.routes.js';

dotenv.config();

const app = express();
const port = Number(process.env.PORT) || 4000;

app.use(express.json());
app.use('/api/auth', authRoutes);
app.use('/api/suppliers', supplierRoutes);
app.use('/api/audit-logs', auditRoutes);

async function start(): Promise<void> {
  try {
    await connectDB();
    app.listen(port, () => {
      console.log(`Server running on http://localhost:${port}`);
    });
  } catch (err) {
    console.error('Failed to start server:', err);
    process.exit(1);
  }
}

start();
