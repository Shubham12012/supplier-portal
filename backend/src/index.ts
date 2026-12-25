import http from 'node:http';
import dotenv from 'dotenv';
import { app } from './app.js';
import { connectDB } from './_config/db.js';
import { initSocket } from './_config/socket.js';
import { startDeadlineJob } from './deadlineJob.js';
import { seedDatabase } from './seed.js';

dotenv.config();

const port = Number(process.env.PORT) || 4000;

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
