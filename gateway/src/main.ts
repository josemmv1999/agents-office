import { fileURLToPath } from 'node:url';
import { ConfigError, loadConfig } from './config.ts';
import { createPcClient } from './pc.ts';
import { HOST, startServer } from './server.ts';
const defaultConfig = fileURLToPath(new URL('../config.local.json', import.meta.url));
try {
  const config = loadConfig(process.env.GATEWAY_CONFIG ?? defaultConfig);
  const pc = createPcClient(config.pcUrl);
  await startServer(config.port, { allowedOrigins: config.allowedOrigins, pc, webDir: config.webDir });
  console.log(`gateway listening on http://${HOST}:${config.port}`);
} catch (error) {
  if (error instanceof ConfigError) console.error(error.message);
  else {
    const code = typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string' ? error.code : null;
    console.error(code ? `Cannot start gateway: ${code}` : 'Cannot start gateway');
  }
  process.exit(1);
}
