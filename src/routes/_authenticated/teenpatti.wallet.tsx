import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { format } from "date-fns";
import { Coins, Gift, Info, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { TpShell } from "@/components/teenpatti/TpShell";
import { Button } from "@/components/ui/button";
import { formatChips } from "@/features/teenpatti/avatars";
import { useAuthSession } from "@/features/teenpatti/session";
import { claimDailyReward } from "@/features/teenpatti/lobby.functions";
import { casinoSound } from "@/features/teenpatti/sounds";
import { WalletRefill } from "@/components/wallet/WalletRefill";
import { coinsRule } from "@/game/wallet-copy";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/teenpatti/wallet")({
  head: () => ({
    meta: [
      { title: "Virtual Chip Wallet — JSK TEEN PATTI" },
      { name: "description", content: "Manage your JSK coins and Teen Patti transaction ledger." },
      { property: "og:title", content: "Virtual Chip Wallet — JSK TEEN PATTI" },
      { property: "og:description", content: "Manage your JSK coins and Teen Patti transaction ledger." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: WalletPage,
});

function WalletPage() {
  const { user, profile, account, refreshAccount } = useAuthSession();
  const claimDailyFn = useServerFn(claimDailyReward);

  const claimMutation = useMutation({
    mutationFn: () => claimDailyFn(),
    onSuccess: async (res) => {
      casinoSound.play("win");
      toast.success(`+${formatChips(res.reward)} coins added to your wallet!`);
      await refreshAccount();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not claim reward"),
  });

  const daily = account?.dailyReward;
  const transactions = account?.transactions ?? [];

  return (
    <TpShell>
      <div className="mx-auto max-w-4xl px-3 sm:px-6 pt-4 pb-8 space-y-5">
        <h1 className="font-display text-2xl font-bold text-primary">Virtual Chip Wallet</h1>

        {!user || !profile ? (
          <div className="rounded-2xl border border-border bg-card p-8 text-center space-y-3">
            <p className="text-sm text-muted-foreground">Sign in to view your coin balance.</p>
            <Link to="/auth" search={{ next: "/teenpatti", admin: false }} className="inline-block jsk-gold-gradient rounded-xl px-5 py-2.5 text-sm font-bold text-primary-foreground">
              Sign In
            </Link>
          </div>
        ) : (
          <>
            {/* Balance Card */}
            <div className="rounded-2xl border border-primary/40 bg-gradient-to-br from-emerald-deep via-card to-background p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <span className="text-xs uppercase tracking-wider text-muted-foreground">Available Balance</span>
                <div className="mt-1 flex items-center gap-2 font-display text-3xl sm:text-4xl font-bold text-primary">
                  <Coins className="h-7 w-7" />
                  <span>{profile.chips.toLocaleString("en-IN")}</span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                  Server-verified balance · one wallet for all four games
                </p>
                <WalletRefill enabled className="mt-2" />
              </div>

              {daily?.enabled && <Button
                disabled={!daily?.canClaim || claimMutation.isPending}
                onClick={() => claimMutation.mutate()}
                className="jsk-gold-gradient text-primary-foreground font-bold border-0 h-11 px-5"
              >
                <Gift className="h-4 w-4 mr-1.5" />
                {daily?.canClaim
                  ? `Claim Daily +${formatChips(daily.nextAmount)}`
                  : "Daily Reward Claimed"}
              </Button>}
            </div>

            {/* Coins notice */}
            <div className="rounded-xl border border-border bg-card/70 p-3.5 flex items-start gap-2.5 text-xs text-muted-foreground">
              <Info className="h-4 w-4 text-primary shrink-0 mt-0.5" />
              <p>
                <strong>One wallet:</strong> Teen Patti is played with your JSK coins. {coinsRule()}
              </p>
            </div>

            {/* Transaction Ledger */}
            <section className="rounded-2xl border border-border bg-card p-4 space-y-3">
              <h2 className="font-display text-base font-bold">Chip Ledger</h2>
              {transactions.length === 0 ? (
                <p className="text-xs text-muted-foreground">No chip transactions yet.</p>
              ) : (
                <div className="divide-y divide-border/60">
                  {transactions.map((tx) => (
                    <div key={tx.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-medium truncate">{tx.description}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {tx.type.replace(/_/g, " ")} • {format(new Date(tx.created_at), "dd MMM, hh:mm a")}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <div className={cn("font-bold", tx.amount >= 0 ? "text-emerald-400" : "text-crimson")}>
                          {tx.amount >= 0 ? `+${formatChips(tx.amount)}` : formatChips(tx.amount)}
                        </div>
                        <div className="text-[10px] text-muted-foreground">Bal: {formatChips(tx.balance_after)}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </TpShell>
  );
}