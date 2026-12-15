import { fileURLToPath } from 'node:url';
import { ConfigError, loadConfig } from './config.ts';
import { errorCode } from './guards.ts';
import { createPcClient } from './pc.ts';
import { HOST, startServer } from './server.ts';
import { sendWakePacket } from './wakeonlan.ts';
const defaultConfig = fileURLToPath(new URL('../config.local.json', import.meta.url));
try {
  const config = loadConfig(process.env.GATEWAY_CONFIG ?? defaultConfig);
  const pc = createPcClient(config.pcUrl);
  await startServer(config.port, {
    allowedOrigins: config.allowedOrigins,
    pc,
    webDir: config.webDir,
    mac: config.mac,
    sendWake: sendWakePacket,
  });
  console.log(`gateway listening on http://${HOST}:${config.port}`);
} catch (error) {
  if (error instanceof ConfigError) console.error(error.message);
  else {
    const code = errorCode(error);
    console.error(code ? `Cannot start gateway: ${code}` : 'Cannot start gateway');
  }
  process.exit(1);
}
