import { createApp } from './app.js';
import { config } from './config/index.js';
import { startSyncScheduler } from './services/scheduler.js';
import { ensureRuntimeSchema } from './db/migrate.js';

const app = createApp();

app.listen(config.port, async () => {
  console.log(`[Server] Lead Follow-Up API running on port ${config.port} (${config.nodeEnv})`);
  await ensureRuntimeSchema();
  startSyncScheduler();
});

