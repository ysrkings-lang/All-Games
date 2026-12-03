import { createFileRoute } from '@tanstack/react-router';
import { BUILD_VERSION, healthPayload } from '@/features/monitor/health';

// Public uptime check: GET https://yeedigames.com/api/health  ->  200 {"ok":true,"version":"..."}  (no data, no login)
export const Route = createFileRoute('/api/health')({
  server: { handlers: { GET: () => new Response(JSON.stringify(healthPayload(BUILD_VERSION())), { status: 200, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } }) } },
});
