import { useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { SiteHeader } from "@/components/aviator/AvHeader";
import { avdb as supabase } from "@/features/aviator/db";
import { computeCrashPoint, sha256Hex } from "@/features/aviator/fairness";

export const Route = createFileRoute("/_authenticated/aviator/fairness")({
  head: () => ({
    meta: [
      { title: "Provably fair — JSK Aviator" },
      {
        name: "description",
        content:
          "Check any JSK Aviator round yourself: the server seed, player seed and round number reproduce the exact crash point.",
      },
      { property: "og:title", content: "Provably fair — JSK Aviator" },
      {
        property: "og:description",
        content: "Verify any JSK Aviator round result yourself with its seeds.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Fairness,
});

interface Result {
  hash: string;
  crash: number;
}

const field =
  "h-11 w-full min-w-0 rounded-lg border border-input bg-background px-3 font-mono text-xs outline-hidden focus-visible:ring-2 focus-visible:ring-ring";

function Fairness() {
  const [serverSeed, setServerSeed] = useState("");
  const [clientSeed, setClientSeed] = useState("");
  const [nonce, setNonce] = useState("");
  const [expected, setExpected] = useState<{ hash: string; crash: number } | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  const rounds = useQuery({
    queryKey: ["fair-rounds"],
    refetchInterval: 15000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("game_rounds")
        .select("id, server_seed, server_seed_hash, client_seed, crash_point")
        .eq("status", "crashed")
        .order("id", { ascending: false })
        .limit(20);
      if (error) throw error;
      return data;
    },
  });

  const verify = async (e: FormEvent) => {
    e.preventDefault();
    const n = Number(nonce);
    if (!serverSeed.trim() || !clientSeed.trim() || !Number.isInteger(n) || n < 1) {
      setResult(null);
      return;
    }
    setResult({
      hash: await sha256Hex(serverSeed.trim()),
      crash: await computeCrashPoint(serverSeed.trim(), clientSeed.trim(), n),
    });
  };

  return (
    <div className="min-h-screen bg-background">
      <SiteHeader />
      <main className="mx-auto max-w-3xl space-y-5 px-4 py-6">
        <div>
          <h1 className="font-display text-3xl font-bold">Provably fair</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Every round's result is fixed by maths before the plane takes off, and it is the same
            for every player. Nobody — not the operator, not staff — can change it based on bets,
            balances or cashouts.
          </p>
        </div>

        <section className="rounded-2xl border bg-card p-4 text-sm leading-relaxed">
          <h2 className="font-display text-lg font-semibold">How a round is decided</h2>
          <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-muted-foreground">
            <li>
              Before betting opens, the server creates a secret random <b>server seed</b> and
              publishes its SHA-256 fingerprint. It can no longer be changed.
            </li>
            <li>
              At take-off, the <b>player seed</b> is taken from the first three players who bet (or
              the previous round's fingerprint if nobody bet).
            </li>
            <li>
              The crash point comes from HMAC-SHA256(server seed, "player seed:round number"): take
              the first 13 hex characters as a number <i>h</i>, then crash = floor(97 × 2⁵² ÷ (2⁵²
              − h)) ÷ 100, never below 1.00x.
            </li>
            <li>After the round, the server seed is revealed so anyone can repeat the sum.</li>
          </ol>
        </section>

        <section className="rounded-2xl border bg-card p-4">
          <h2 className="font-display text-lg font-semibold">Verify a round</h2>
          <form onSubmit={(e) => void verify(e)} className="mt-3 space-y-3">
            <label className="block space-y-1 text-sm">
              <span>Server seed</span>
              <input
                className={field}
                value={serverSeed}
                maxLength={200}
                onChange={(e) => setServerSeed(e.target.value)}
              />
            </label>
            <label className="block space-y-1 text-sm">
              <span>Player seed</span>
              <input
                className={field}
                value={clientSeed}
                maxLength={300}
                onChange={(e) => setClientSeed(e.target.value)}
              />
            </label>
            <label className="block space-y-1 text-sm">
              <span>Round number</span>
              <input
                className={field}
                inputMode="numeric"
                value={nonce}
                onChange={(e) => setNonce(e.target.value.replace(/\D/g, "").slice(0, 12))}
              />
            </label>
            <button
              type="submit"
              className="font-display h-11 rounded-xl bg-success px-5 font-bold text-success-foreground uppercase"
            >
              Verify
            </button>
          </form>
          {result && (
            <dl className="mt-4 space-y-2 rounded-xl bg-background p-3 text-sm" role="status">
              <div>
                <dt className="text-xs text-muted-foreground">Calculated crash point</dt>
                <dd className="font-display text-2xl font-bold" data-testid="verify-result">
                  {result.crash.toFixed(2)}x
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Server seed fingerprint (SHA-256)</dt>
                <dd className="font-mono text-xs break-all">{result.hash}</dd>
              </div>
              {expected && (
                <p
                  className={
                    expected.hash === result.hash && expected.crash === result.crash
                      ? "font-semibold text-success"
                      : "font-semibold text-primary"
                  }
                >
                  {expected.hash === result.hash && expected.crash === result.crash
                    ? "Match — this is exactly what was published and played."
                    : "Does not match the published round."}
                </p>
              )}
            </dl>
          )}
        </section>

        <section className="rounded-2xl border bg-card p-4">
          <h2 className="font-display text-lg font-semibold">Recent rounds</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Tap a round to load its seeds into the checker above.
          </p>
          <ul className="mt-3 space-y-1.5">
            {rounds.isPending && <li className="text-sm text-muted-foreground">Loading…</li>}
            {rounds.isError && (
              <li className="text-sm text-muted-foreground">Could not load rounds right now.</li>
            )}
            {rounds.data?.length === 0 && (
              <li className="text-sm text-muted-foreground">No finished rounds yet.</li>
            )}
            {rounds.data?.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => {
                    setServerSeed(r.server_seed ?? "");
                    setClientSeed(r.client_seed ?? "");
                    setNonce(String(r.id));
                    setExpected({ hash: r.server_seed_hash, crash: r.crash_point ?? 0 });
                    setResult(null);
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                  className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-lg bg-surface/60 px-3 py-2 text-left text-xs hover:bg-surface"
                >
                  <span className="font-semibold tabular-nums">#{r.id}</span>
                  <span className="truncate font-mono text-muted-foreground">
                    {r.server_seed_hash}
                  </span>
                  <span className="font-display font-bold tabular-nums">
                    {(r.crash_point ?? 0).toFixed(2)}x
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}
