import http from 'node:http';
import dotenv from 'dotenv';
import express from 'express';
import { connectDB } from './_config/db.js';
import { initSocket } from './_config/socket.js';
import { startDeadlineJob } from './deadlineJob.js';
import { seedDatabase } from './seed.js';
import auditRoutes from './routes/audit.routes.js';
import authRoutes from './routes/auth.routes.js';
import clockRoutes from './routes/clock.routes.js';
import notificationRoutes from './routes/notification.routes.js';
import partRoutes from './routes/part.routes.js';
import quoteRoutes from './routes/quote.routes.js';
import rfqRoutes from './routes/rfq.routes.js';
import supplierRoutes from './routes/supplier.routes.js';

dotenv.config();

const app = express();
const port = Number(process.env.PORT) || 4000;

app.use(express.json());
// Lightweight health endpoint used by Docker Compose startup checks.
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok' });
});
app.use('/api/auth', authRoutes);
app.use('/api/suppliers', supplierRoutes);
app.use('/api/audit-logs', auditRoutes);
app.use('/api/parts', partRoutes);
app.use('/api/rfqs', rfqRoutes);
app.use('/api/quotes', quoteRoutes);
app.use('/api/clock', clockRoutes);
app.use('/api/notifications', notificationRoutes);

const server = http.createServer(app);
initSocket(server);

async function start(): Promise<void> {
  try {
    await connectDB();
    await seedDatabase();
    startDeadlineJob();
    server.listen(port, () => {
      console.log(`Server running on http://localhost:${port}`);
    });
  } catch (err) {
    console.error('Failed to start server:', err);
    process.exit(1);
  }
}

start();
