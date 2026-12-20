import { buildApp } from './app.ts';
import { config } from './config.ts';
import { prisma } from './db.ts';
import { closeRedis } from './redis.ts';
import { closeQueues } from './queue.ts';
import { startEventSubscriber, stopEventSubscriber } from './services/events.ts';

async function main() {
  const app = await buildApp();
  await startEventSubscriber();
  await app.listen({ port: config.PORT, host: config.HOST });
  app.log.info(`Marla API listening on ${config.HOST}:${config.PORT} (agent execution: ${config.AGENT_EXECUTION})`);

  const shutdown = async () => {
    await app.close();
    await stopEventSubscriber();
    await closeQueues();
    await closeRedis();
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

main().catch((err) => {
  console.error('API failed to start', err);
  process.exit(1);
});
