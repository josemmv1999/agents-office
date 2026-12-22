import type { IncomingMessage } from 'node:http';
export const MAX_BODY_BYTES = 32 * 1024;
function isJsonContentType(value: string | undefined): boolean {
  const [mediaType = ''] = (value ?? '').split(';');
  return mediaType.trim().toLowerCase() === 'application/json';
}
export function readJsonBody(req: IncomingMessage, maxBytes: number): Promise<unknown | null> {
  if (!isJsonContentType(req.headers['content-type'])) {
    req.resume();
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const cleanup = () => req.off('data', onData).off('end', onEnd).off('error', onError);
    const finish = (value: unknown | null) => { cleanup(); resolve(value); };
    const onData = (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) {
        req.resume();
        finish(null);
        return;
      }
      chunks.push(chunk);
    };
    const onEnd = () => {
      try {
        finish(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        finish(null);
      }
    };
    const onError = () => finish(null);
    req.on('data', onData).on('end', onEnd).on('error', onError);
  });
}
