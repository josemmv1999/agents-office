import { ConfigError, loadConfig } from './config.ts';
import { HOST, startServer } from './server.ts';

try {
  const config = loadConfig(process.env.AGENT_OFFICE_CONFIG ?? 'config.local.json');
  await startServer(config.port, { allowedOrigins: config.allowedOrigins });
  console.log(`agent-server listening on http://${HOST}:${config.port}`);
} catch (error) {
  console.error(error instanceof ConfigError ? error.message : 'Cannot start agent-server');
  process.exit(1);
}
