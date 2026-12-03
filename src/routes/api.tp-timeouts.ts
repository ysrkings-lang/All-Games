import { createFileRoute } from '@tanstack/react-router';

// Called every few seconds by the background worker (src/server/worker.ts), not by browsers: POST /api/tp-timeouts with the worker token.
// It finds Teen Patti rounds whose turn timer has run out while it is a PERSON's turn and runs the normal timeout check for them
// (an offline person gets one +30 s grace, then is packed; it never bets). Any other caller gets a plain 404.
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
export const Route = createFileRoute('/api/tp-timeouts')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { authorizedWorker } = await import('@/features/teenpatti/timeouts.server');
        if (!authorizedWorker(request.headers, process.env['SUPABASE_SERVICE_ROLE_KEY'])) return new Response('Not found', { status: 404 });
        const { pickTimedOut } = await import('@/features/teenpatti/timeouts');
        const { runTimeoutCheck } = await import('@/features/teenpatti/game.functions');
        const admin = (await import('@/integrations/supabase/client.server')).supabaseAdmin as any;
        const now = Date.now();
        const rounds = await admin.from('tp_rounds').select('id,table_id,current_turn_seat,turn_deadline_at').eq('status', 'playing').lt('turn_deadline_at', new Date(now).toISOString()).limit(50);
        if (rounds.error) return json({ ok: false }, 500);
        if (!(rounds.data ?? []).length) return json({ ok: true, due: 0, handled: 0 });
        const seats = await admin.from('tp_seats').select('table_id,seat_index,user_id,is_bot,status').in('table_id', rounds.data.map((r: { table_id: string }) => r.table_id));
        if (seats.error) return json({ ok: false }, 500);
        const due = pickTimedOut(rounds.data, seats.data ?? [], now);
        let handled = 0;
        for (const d of due) { try { await runTimeoutCheck(d.tableId, d.userId); handled++; } catch { /* "Table changed, retry": the next tick looks again */ } }
        return json({ ok: true, due: due.length, handled });
      },
    },
  },
});
