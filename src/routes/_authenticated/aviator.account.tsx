import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { avdb } from "@/features/aviator/db";
import { errorMessage, money } from "@/features/aviator/format";
import { SiteHeader } from "@/components/aviator/AvHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { WalletRefill } from "@/components/wallet/WalletRefill";
import { useAuth } from "@/features/aviator/session";

export const Route = createFileRoute("/_authenticated/aviator/account")({
  head: () => ({ meta: [{ title: "My Aviator account — JSK Gaming" }] }),
  component: AviatorAccount,
});

interface Row { balance: number; currency: string; age_confirmed: boolean; max_bet: number | null; daily_loss_limit: number | null; excluded_until: string | null }

/** Aviator account: your coins (the one wallet), 18+ confirmation, personal limits and self-exclusion. Coins are bought and withdrawn on the Deposit and Withdraw pages. */
function AviatorAccount() {
  const { user } = useAuth();
  const [row, setRow] = useState<Row | null>(null);
  const [maxBet, setMaxBet] = useState("");
  const [lossLimit, setLossLimit] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    if (!user) return;
    await avdb.rpc("av_ensure_player", { p_name: (user.user_metadata?.["display_name"] as string | undefined) ?? null, p_currency: (user.user_metadata?.["currency"] as string | undefined) ?? "INR", p_age_confirmed: user.user_metadata?.["age_confirmed"] === "true" });
    const [w, p, l] = await Promise.all([
      avdb.from("wallets").select("coins").eq("user_id", user.id).maybeSingle(), // the ONE wallet
      avdb.from("av_profiles").select("currency, age_confirmed_at").eq("id", user.id).maybeSingle(),
      avdb.from("av_limits").select("max_bet, daily_loss_limit, self_excluded_until").eq("user_id", user.id).maybeSingle(),
    ]);
    setRow({ balance: Number(w.data?.coins ?? 0), currency: p.data?.currency ?? "INR", age_confirmed: !!p.data?.age_confirmed_at, max_bet: l.data?.max_bet ?? null, daily_loss_limit: l.data?.daily_loss_limit ?? null, excluded_until: l.data?.self_excluded_until ?? null });
    setMaxBet(l.data?.max_bet != null ? String(l.data.max_bet) : ""); setLossLimit(l.data?.daily_loss_limit != null ? String(l.data.daily_loss_limit) : "");
  }
  useEffect(() => { void load(); }, [user?.id]);

  async function run(label: string, fn: () => PromiseLike<{ error: { message: string } | null }>) {
    setBusy(true);
    const { error } = await fn();
    setBusy(false);
    if (error) toast.error(errorMessage(error)); else { toast.success(label); await load(); }
  }

  return (
    <div className="av-theme min-h-screen bg-background text-foreground">
      <SiteHeader balance={row?.balance ?? null} currency={row?.currency ?? null} />
      <main className="mx-auto max-w-xl space-y-6 px-4 py-6" data-testid="av-account">
        <h1 className="font-display text-2xl font-bold">My Aviator account</h1>
        <section className="rounded-xl border bg-card p-4">
          <p className="text-sm text-muted-foreground">Your coins (one wallet for all four games)</p>
          <p className="mt-1 text-3xl font-bold tabular-nums" data-testid="av-balance">{row ? money(row.balance, row.currency) : "…"}</p>
          <WalletRefill enabled className="mt-3" />
        </section>
        <section className="rounded-xl border bg-card p-4">
          <h2 className="font-semibold">18+ confirmation</h2>
          {row?.age_confirmed ? <p className="mt-1 text-sm text-success">Confirmed.</p> : <><p className="mt-1 text-sm text-muted-foreground">You must confirm you are 18 or older to place bets.</p><Button className="mt-3" disabled={busy} onClick={() => run("Thank you", () => avdb.rpc("av_confirm_age"))}>I am 18 or older</Button></>}
        </section>
        <section className="rounded-xl border bg-card p-4">
          <h2 className="font-semibold">Your limits</h2>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <div><Label htmlFor="av-max">Max bet</Label><Input id="av-max" inputMode="decimal" value={maxBet} onChange={(e) => setMaxBet(e.target.value)} placeholder="none" /></div>
            <div><Label htmlFor="av-loss">Daily loss limit</Label><Input id="av-loss" inputMode="decimal" value={lossLimit} onChange={(e) => setLossLimit(e.target.value)} placeholder="none" /></div>
          </div>
          <Button className="mt-3" disabled={busy} onClick={() => run("Limits saved", () => avdb.rpc("av_update_limits", { p_max_bet: maxBet === "" ? null : Number(maxBet), p_daily_loss_limit: lossLimit === "" ? null : Number(lossLimit) }))}>Save limits</Button>
        </section>
        <section className="rounded-xl border bg-card p-4">
          <h2 className="font-semibold">Take a break</h2>
          {row?.excluded_until && new Date(row.excluded_until) > new Date() && <p className="mt-1 text-sm text-gold">Self-excluded until {new Date(row.excluded_until).toLocaleDateString()}.</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            {[1, 7, 30, 90].map((d) => <Button key={d} variant="outline" disabled={busy} onClick={() => { if (window.confirm(`Block Aviator bets for ${d} day(s)? This cannot be undone.`)) void run("Break started", () => avdb.rpc("av_self_exclude", { p_days: d })); }}>{d} day{d > 1 ? "s" : ""}</Button>)}
          </div>
        </section>
        <Link to="/aviator" className="inline-block text-sm text-gold underline">Back to the game</Link>
      </main>
    </div>
  );
}
