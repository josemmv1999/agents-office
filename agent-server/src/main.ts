import { fileURLToPath } from 'node:url';
import { ConfigError, loadConfig } from './config.ts';
import { createOfficeService } from './office.ts';
import { HOST, startServer } from './server.ts';

const defaultConfig = fileURLToPath(new URL('../config.local.json', import.meta.url));

try {
  const config = loadConfig(process.env.AGENT_OFFICE_CONFIG ?? defaultConfig);
  const office = createOfficeService({ claudePath: config.claudePath, floors: config.floors });
  await startServer(config.port, { allowedOrigins: config.allowedOrigins, getOffice: office.getSnapshot });
  console.log(`agent-server listening on http://${HOST}:${config.port}`);
} catch (error) {
  if (error instanceof ConfigError) console.error(error.message);
  else {
    const code = typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string' ? error.code : null;
    console.error(code ? `Cannot start agent-server: ${code}` : 'Cannot start agent-server');
  }
  process.exit(1);
}
