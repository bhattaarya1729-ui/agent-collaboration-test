import { createApp } from './app.js';
import { config } from './lib/config.js';
import { prisma } from './lib/db.js';
import { startJobs, stopJobs } from './jobs/jobs.js';

const app = createApp();
const server = app.listen(config.PORT, () => {
  console.log(`saas-backend listening on :${config.PORT} (${config.NODE_ENV})`);
  startJobs();
});

async function shutdown(signal: string): Promise<void> {
  console.log(`${signal} received, shutting down`);
  stopJobs();
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
