import { env } from './env';

/**
 * Waits until every microservice is up. Free hosting tiers cold-start / power off when idle,
 * so this "warms" the stack before the first test and fails fast with a clear message.
 */
export default async function globalSetup() {
  if (process.env.SKIP_WARMUP === 'true') return;
  const url = `${env.apiBaseUrl}/api/health`;
  const deadline = Date.now() + Number(process.env.WARMUP_TIMEOUT_MS || 180_000);
  let last = 'no response';

  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      const body = await res.text();
      last = `${res.status} ${body}`;
      if (res.ok) {
        console.log(`[warmup] stack healthy: ${body}`);
        return;
      }
    } catch (e) {
      last = (e as Error).message;
    }
    await new Promise((r) => setTimeout(r, 3_000));
  }
  throw new Error(`Stack not healthy at ${url} - last response: ${last}`);
}
