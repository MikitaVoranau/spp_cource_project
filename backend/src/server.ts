import http from 'http';
import { createApp } from './app';
import { env } from './config/env';
import { prisma } from './db/prisma';
import { notificationHub } from './ws/notificationHub';

export function startServer(port = env.port) {
  const app = createApp();
  const server = http.createServer(app);
  notificationHub.attach(server);

  server.listen(port, () => {
    console.log(`Backend server listening on http://localhost:${port}`);
  });

  const shutdown = async () => {
    await notificationHub.close();
    server.close(async () => {
      await prisma.$disconnect();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  return server;
}

if (require.main === module) {
  startServer();
}
