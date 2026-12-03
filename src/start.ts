import { createStart, createCsrfMiddleware, createMiddleware } from "@tanstack/react-start";

import { renderErrorPage } from "./lib/error-page";
import { attachSupabaseAuth } from "@/integrations/supabase/auth-attacher";

const errorMiddleware = createMiddleware().server(async ({ next }) => {
  try {
    return await next();
  } catch (error) {
    if (error != null && typeof error === "object" && "statusCode" in error) {
      throw error;
    }
    console.error(error);
    return new Response(renderErrorPage(), {
      status: 500,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
});

// Times every server-function call (p50 / p95 on /admin/health) and writes unexpected errors into app_errors. It never changes the answer or the error.
const monitorMiddleware = createMiddleware({ type: "function" }).server(async ({ next, serverFnMeta }) => {
  const name = serverFnMeta?.name ?? "unknown";
  const t0 = performance.now();
  try {
    const r = await next();
    const { stats } = await import("@/features/monitor/monitor.server");
    stats.record(name, performance.now() - t0, true);
    return r;
  } catch (error) {
    const { stats, logAppError } = await import("@/features/monitor/monitor.server");
    stats.record(name, performance.now() - t0, false);
    if (!(error != null && typeof error === "object" && ("isRedirect" in error || "isNotFound" in error))) {
      const { getRequest } = await import("@tanstack/react-start/server");
      const { userIdFromAuthHeader } = await import("@/features/monitor/errors");
      void logAppError({ source: name, error, userId: userIdFromAuthHeader(getRequest().headers.get("authorization")) });
    }
    throw error;
  }
});

// Start installs this automatically when src/start.ts is absent; defining the
// file opts out, so re-add it explicitly to keep server functions protected
// from cross-site requests.
const csrfMiddleware = createCsrfMiddleware({
  filter: (ctx) => ctx.handlerType === "serverFn",
});

// requestMiddleware runs on every request; functionMiddleware only on server functions, where
// client sendContext is unvalidated input. Append to these arrays, never replace them.
// Enabling Lovable Cloud adds functionMiddleware: [attachSupabaseAuth, monitorMiddleware], the bearer token that
// requireSupabaseAuth server functions need. Add it by hand only if Lovable Cloud or a
// user-managed Supabase project is connected, no middleware here sets Authorization, and the
// project did not intentionally replace it.
export const startInstance = createStart(() => ({
  functionMiddleware: [attachSupabaseAuth],
  requestMiddleware: [errorMiddleware, csrfMiddleware],
}));
