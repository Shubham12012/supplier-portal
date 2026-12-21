import dotenv from 'dotenv';
import express from 'express';
import { connectDB } from './_config/db.js';
import authRoutes from './routes/auth.routes.js';

dotenv.config();

const app = express();
const port = Number(process.env.PORT) || 4000;

app.use(express.json());
app.use('/api/auth', authRoutes);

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
