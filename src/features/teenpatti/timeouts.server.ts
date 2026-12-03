// Server and worker only. The worker calls POST /api/tp-timeouts on the app (same machine) to run the Teen Patti turn timers. The call carries a token made from the
// server's private key, so nobody on the internet can trigger it; a request that came in through Nginx (it carries a forwarded address) is refused as well.
import { createHmac, timingSafeEqual } from 'node:crypto';

export const TP_WORKER_HEADER = 'x-jsk-worker';
export const workerToken = (secret: string): string => createHmac('sha256', secret).update('jsk-tp-timeouts-v1').digest('hex');

type HeaderBag = { get(name: string): string | null };
export function authorizedWorker(headers: HeaderBag, secret: string | undefined): boolean {
  if (!secret) return false;
  if (headers.get('x-forwarded-for') || headers.get('x-real-ip') || headers.get('forwarded')) return false; // came from the internet through the proxy, not from the worker
  const got = headers.get(TP_WORKER_HEADER); if (!got) return false;
  const want = Buffer.from(workerToken(secret)); const have = Buffer.from(got);
  return want.length === have.length && timingSafeEqual(want, have);
}
