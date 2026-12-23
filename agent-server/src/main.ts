import { fileURLToPath } from 'node:url';
import { suggest } from './boss.ts';
import { ConfigError, loadConfig } from './config.ts';
import { createKeepAwake } from './keep-awake.ts';
import { createOfficeService } from './office.ts';
import { HOST, startServer } from './server.ts';
import { createTaskLauncher } from './tasks.ts';

const defaultConfig = fileURLToPath(new URL('../config.local.json', import.meta.url));
const POLL_INTERVAL_MS = 30_000;

try {
  const config = loadConfig(process.env.AGENT_OFFICE_CONFIG ?? defaultConfig);
  const keepAwake = createKeepAwake();
  const office = createOfficeService({
    claudePath: config.claudePath,
    opencodePath: config.opencodePath,
    floors: config.floors,
    keepAwake,
  });
  const launchTask = createTaskLauncher({
    claudePath: config.claudePath,
    floors: config.floors,
    onLaunched: () => {
      office.refresh().catch(() => console.error('Office refresh failed'));
    },
  }).launch;
  await startServer(config.port, {
    allowedOrigins: config.allowedOrigins,
    getOffice: office.getSnapshot,
    suggest: (task) => suggest(config.claudePath, task),
    launchTask,
  });
  const poll = () => {
    office.getSnapshot().catch(() => console.error('Office poll failed'));
  };
  poll();
  setInterval(poll, POLL_INTERVAL_MS);
  console.log(`agent-server listening on http://${HOST}:${config.port}`);
} catch (error) {
  if (error instanceof ConfigError) console.error(error.message);
  else {
    const code =
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      typeof error.code === 'string'
        ? error.code
        : null;
    console.error(code ? `Cannot start agent-server: ${code}` : 'Cannot start agent-server');
  }
  process.exit(1);
}
