import { buildApp } from './app.ts';
import { config } from './config.ts';
import { prisma } from './db.ts';
import { closeQueues } from './queue.ts';
import { checkWorker } from './services/system.ts';
import { startEventSubscriber, stopEventSubscriber } from './services/events.ts';

async function main() {
  const app = await buildApp();
  await startEventSubscriber();
  await app.listen({ port: config.PORT, host: config.HOST });
  app.log.info(`Juanita API listening on ${config.HOST}:${config.PORT} (agent execution: ${config.AGENT_EXECUTION})`);

  const watch = config.AGENT_EXECUTION === 'queue' ? setInterval(() => void checkWorker().catch((err) => app.log.error({ err }, 'worker check failed')), 60_000) : undefined;

  const shutdown = async () => {
    clearInterval(watch);
    await app.close();
    await stopEventSubscriber();
    await closeQueues();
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
