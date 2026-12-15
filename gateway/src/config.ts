import { readFileSync, statSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { errorCode, isRecord } from './guards.ts';
export interface GatewayConfig {
  port: number;
  allowedOrigins: string[];
  pcUrl: string;
  webDir: string;
  mac: string;
}
export class ConfigError extends Error {
  constructor(errors: string[]) {
    super(`Invalid config:\n- ${errors.join('\n- ')}`);
    this.name = 'ConfigError';
  }
}
const ORIGIN_PROTOCOLS: readonly string[] = ['http:', 'https:'];
const ORIGIN_HINT = 'must be an origin such as http://100.64.0.2:4310 (no path, no trailing slash)';
const MAC_PATTERN = /^[0-9a-f]{2}([:-])[0-9a-f]{2}(\1[0-9a-f]{2}){4}$/i;
function parsePort(value: unknown, errors: string[]): number | null {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 65535) return value;
  errors.push('port must be an integer between 1 and 65535');
  return null;
}
function isOriginUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return ORIGIN_PROTOCOLS.includes(url.protocol) && url.origin === value;
  } catch {
    return false;
  }
}
function parseOrigins(value: unknown, errors: string[]): string[] | null {
  if (!Array.isArray(value) || value.length === 0) {
    errors.push('allowedOrigins must be an array with at least one origin');
    return null;
  }
  return value.flatMap((origin, index) => {
    if (isOriginUrl(origin)) return [origin];
    errors.push(`allowedOrigins[${index}] ${ORIGIN_HINT}`);
    return [];
  });
}
function parsePcUrl(value: unknown, errors: string[]): string | null {
  if (isOriginUrl(value)) return value;
  errors.push(`pcUrl ${ORIGIN_HINT}`);
  return null;
}
function parseWebDir(value: unknown, errors: string[]): string | null {
  if (typeof value !== 'string' || !isAbsolute(value)) {
    errors.push('webDir must be an absolute path');
    return null;
  }
  try {
    if (statSync(value).isDirectory()) return value;
  } catch {}
  errors.push('webDir does not exist or is not a directory');
  return null;
}
function parseMac(value: unknown, errors: string[]): string | null {
  if (typeof value === 'string' && MAC_PATTERN.test(value)) return value;
  errors.push('mac must be a MAC address such as aa:bb:cc:dd:ee:ff');
  return null;
}
export function validateConfig(value: unknown): GatewayConfig {
  if (!isRecord(value)) throw new ConfigError(['config must be an object']);
  const errors: string[] = [];
  const port = parsePort(value.port, errors);
  const allowedOrigins = parseOrigins(value.allowedOrigins, errors);
  const pcUrl = parsePcUrl(value.pcUrl, errors);
  const webDir = parseWebDir(value.webDir, errors);
  const mac = parseMac(value.mac, errors);
  if (
    port === null ||
    allowedOrigins === null ||
    pcUrl === null ||
    webDir === null ||
    mac === null ||
    errors.length > 0
  ) {
    throw new ConfigError(errors);
  }
  return { port, allowedOrigins, pcUrl, webDir, mac };
}
function readText(filePath: string): string {
  try {
    return readFileSync(filePath, 'utf8');
  } catch (error) {
    const code = errorCode(error);
    const suffix = code === null ? '' : ` (${code})`;
    throw new ConfigError([`cannot read config file "${filePath}"${suffix}`]);
  }
}
function parseJson(raw: string, filePath: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    throw new ConfigError([`config file "${filePath}" is not valid JSON`]);
  }
}
export function loadConfig(filePath: string): GatewayConfig {
  return validateConfig(parseJson(readText(filePath), filePath));
}
