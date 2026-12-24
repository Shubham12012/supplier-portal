import dotenv from 'dotenv';
import express from 'express';
import { connectDB } from './_config/db.js';
import { startDeadlineJob } from './deadlineJob.js';
import auditRoutes from './routes/audit.routes.js';
import authRoutes from './routes/auth.routes.js';
import clockRoutes from './routes/clock.routes.js';
import partRoutes from './routes/part.routes.js';
import quoteRoutes from './routes/quote.routes.js';
import rfqRoutes from './routes/rfq.routes.js';
import supplierRoutes from './routes/supplier.routes.js';

dotenv.config();

const app = express();
const port = Number(process.env.PORT) || 4000;

app.use(express.json());
app.use('/api/auth', authRoutes);
app.use('/api/suppliers', supplierRoutes);
app.use('/api/audit-logs', auditRoutes);
app.use('/api/parts', partRoutes);
app.use('/api/rfqs', rfqRoutes);
app.use('/api/quotes', quoteRoutes);
app.use('/api/clock', clockRoutes);

async function start(): Promise<void> {
  try {
    await connectDB();
    startDeadlineJob();
    app.listen(port, () => {
      console.log(`Server running on http://localhost:${port}`);
    });
  } catch (err) {
    console.error('Failed to start server:', err);
    process.exit(1);
  }
}

start();
