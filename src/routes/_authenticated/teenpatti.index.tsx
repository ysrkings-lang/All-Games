import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { queryOptions, useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Coins, KeyRound, Plus, Sparkles, Users } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { TpShell } from "@/components/teenpatti/TpShell";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatChips } from "@/features/teenpatti/avatars";
import { useAuthSession } from "@/features/teenpatti/session";
import { createGameTable, findTableByCode, getLobbyData } from "@/features/teenpatti/lobby.functions";
import { NotEnoughCoins } from "@/components/wallet/NotEnoughCoins";
import { cn } from "@/lib/utils";

const gamesLobbyOptions = queryOptions({
  queryKey: ["lobby-data"],
  queryFn: () => getLobbyData(),
  staleTime: 10_000,
});

export const Route = createFileRoute("/_authenticated/teenpatti/")({
  loader: ({ context }) => context.queryClient.ensureQueryData(gamesLobbyOptions),
  head: () => ({
    meta: [
      { title: "Games Lobby — JSK TEEN PATTI" },
      { name: "description", content: "Browse all 7 Teen Patti game modes, active multiplayer tables, and private rooms." },
      { property: "og:title", content: "Games Lobby — JSK TEEN PATTI" },
      { property: "og:description", content: "Browse all 7 Teen Patti game modes, active multiplayer tables, and private rooms." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: GamesLobbyPage,
});

function GamesLobbyPage() {
  const { data: lobby } = useSuspenseQuery(gamesLobbyOptions);
  const { user, profile } = useAuthSession();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const createTableFn = useServerFn(createGameTable);
  const findByCodeFn = useServerFn(findTableByCode);

  const [selectedMode, setSelectedMode] = useState<string>("all");
  const [modeOpen, setModeOpen] = useState(true);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [joinCodeOpen, setJoinCodeOpen] = useState(false);
  const [tableName, setTableName] = useState("Royal VIP Table");
  const [tableMode, setTableMode] = useState<"classic" | "joker" | "muflis" | "ak47" | "999" | "6patti" | "private">("classic");
  const [subMode, setSubMode] = useState<"classic" | "joker" | "muflis" | "ak47" | "999" | "6patti">("classic");
  const [bootAmount, setBootAmount] = useState(10);
  const [maxPlayers, setMaxPlayers] = useState(6);
  const [isPrivate, setIsPrivate] = useState(false);
  const [roomCode, setRoomCode] = useState("");

  const createMutation = useMutation({
    mutationFn: () =>
      createTableFn({
        data: {
          name: tableName,
          modeId: tableMode,
          subMode: tableMode === "private" ? subMode : undefined,
          bootAmount,
          maxPlayers,
          isPrivate: isPrivate || tableMode === "private",
        },
      }),
    onSuccess: async (table) => {
      setCreateOpen(false);
      await queryClient.invalidateQueries({ queryKey: ["lobby-data"] });
      toast.success(
        table.room_code ? `Private table created! Room code: ${table.room_code}` : `Table "${table.name}" created!`,
      );
      void navigate({ to: "/teenpatti/table/$tableId", params: { tableId: table.id } });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not create table"),
  });

  const joinCodeMutation = useMutation({
    mutationFn: () => findByCodeFn({ data: { roomCode } }),
    onSuccess: (table) => {
      setJoinCodeOpen(false);
      void navigate({ to: "/teenpatti/table/$tableId", params: { tableId: table.id } });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Room not found"),
  });

  const handleCreateSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      void navigate({ to: "/auth", search: { next: "/teenpatti", admin: false } });
      return;
    }
    createMutation.mutate();
  };

  const handleCodeSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      void navigate({ to: "/auth", search: { next: "/teenpatti", admin: false } });
      return;
    }
    joinCodeMutation.mutate();
  };

  const filteredTables =
    selectedMode === "all" ? lobby.tables : lobby.tables.filter((t) => t.mode_id === selectedMode);

  const activeModeObj = lobby.modes.find((m) => m.id === selectedMode);

  return (
    <TpShell>
      <div className="mx-auto max-w-6xl px-3 sm:px-6 pt-4 pb-8 space-y-5">
        <Dialog open={rulesOpen} onOpenChange={setRulesOpen}>
          <DialogContent className="max-w-md">
            <DialogHeader><DialogTitle>Table rules</DialogTitle></DialogHeader>
            <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
              <li>Everyone pays the boot, then gets 3 cards. Best hand wins the pot.</li>
              <li>Blind = current stake (2x to raise). Seen = double: Chaal 2x stake, Chaal 2x 4x stake.</li>
              <li>Show needs 2 players left. Side Show only between seen players.</li>
              <li>The pot reaching the Win Pot forces a show. A missed turn is packed automatically.</li>
            </ul>
          </DialogContent>
        </Dialog>
        <Dialog open={modeOpen} onOpenChange={setModeOpen}>
          <DialogContent data-testid="tp-mode-select" className="max-w-md border-primary/40 bg-card">
            <DialogHeader>
              <DialogTitle className="font-display text-center text-primary">Choose a mode</DialogTitle>
            </DialogHeader>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                data-testid="tp-mode-teenpatti"
                onClick={() => setModeOpen(false)}
                className="flex flex-col items-center gap-2 rounded-xl border-2 border-primary bg-gradient-to-b from-[#6b1230] to-[#2a0a18] p-5 text-center font-display text-lg font-bold text-white shadow-lg"
              >
                <Users className="h-8 w-8 text-primary" aria-hidden />
                Teen Patti
                <span className="text-xs font-normal text-white/70">Boot tables</span>
              </button>
              <div
                data-testid="tp-mode-nolimit"
                aria-disabled="true"
                className="flex flex-col items-center gap-2 rounded-xl border-2 border-white/15 bg-white/5 p-5 text-center font-display text-lg font-bold text-white/50"
              >
                <Sparkles className="h-8 w-8" aria-hidden />
                No-Limit
                <span className="rounded-full bg-white/10 px-2 py-0.5 text-xs font-semibold">Coming soon</span>
              </div>
            </div>
          </DialogContent>
        </Dialog>
        <div className="flex items-center justify-between gap-3">
          <div data-testid="tp-lobby-balance" className="flex items-center gap-1.5 rounded-full border border-primary/40 bg-card px-3 py-1.5 text-sm font-bold text-primary">
            <Coins className="h-4 w-4" aria-hidden />
            {formatChips(profile?.chips ?? 0)}
          </div>
          <h2 className="font-display text-xl font-bold uppercase tracking-widest text-primary">Teen Patti</h2>
          <Button variant="ghost" size="sm" onClick={() => void navigate({ to: "/" })} aria-label="Close lobby">✕</Button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-primary">Teen Patti Lobby</h1>
            <p className="text-xs sm:text-sm text-muted-foreground">
              Choose from 7 royal variations or host a private table with friends
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Dialog open={joinCodeOpen} onOpenChange={setJoinCodeOpen}>
              <DialogTrigger asChild>
                <Button variant="outline" size="sm" className="border-primary/40">
                  <KeyRound className="h-4 w-4 mr-1.5 text-primary" /> Join Code
                </Button>
              </DialogTrigger>
              <DialogContent className="bg-card border-primary/30 max-w-sm">
                <DialogHeader>
                  <DialogTitle className="font-display text-primary">Join Private Table</DialogTitle>
                </DialogHeader>
                <form onSubmit={handleCodeSubmit} className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="room-code">6-Character Room Code</Label>
                    <Input
                      id="room-code"
                      required
                      value={roomCode}
                      onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                      placeholder="e.g. JSK79A"
                      className="uppercase tracking-widest font-bold text-center text-lg"
                    />
                  </div>
                  <Button
                    type="submit"
                    disabled={joinCodeMutation.isPending}
                    className="w-full jsk-gold-gradient text-primary-foreground font-bold border-0"
                  >
                    {joinCodeMutation.isPending ? "Finding Table..." : "Enter Private Room"}
                  </Button>
                </form>
              </DialogContent>
            </Dialog>

            <Dialog open={createOpen} onOpenChange={setCreateOpen}>
              <DialogTrigger asChild>
                <Button size="sm" className="jsk-gold-gradient text-primary-foreground font-bold border-0">
                  <Plus className="h-4 w-4 mr-1" /> Create Table
                </Button>
              </DialogTrigger>
              <DialogContent className="bg-card border-primary/30 max-w-md">
                <DialogHeader>
                  <DialogTitle className="font-display text-primary">Create Teen Patti Table</DialogTitle>
                </DialogHeader>
                <form onSubmit={handleCreateSubmit} className="space-y-3.5">
                  <div className="space-y-1">
                    <Label htmlFor="t-name">Table Name</Label>
                    <Input id="t-name" required value={tableName} onChange={(e) => setTableName(e.target.value)} />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label htmlFor="t-mode">Game Mode</Label>
                      <select
                        id="t-mode"
                        value={tableMode}
                        onChange={(e) => setTableMode(e.target.value as typeof tableMode)}
                        className="w-full h-10 rounded-md border border-input bg-background px-3 text-sm"
                      >
                        <option value="classic">Classic Teen Patti</option>
                        <option value="joker">Joker Teen Patti</option>
                        <option value="muflis">Muflis</option>
                        <option value="ak47">AK47</option>
                        <option value="999">999 Royal</option>
                        <option value="6patti">6 Patti</option>
                        <option value="private">Private Table</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="t-boot">Boot Stake (coins) · you sit with 10× boot</Label>
                      <select
                        id="t-boot"
                        value={bootAmount}
                        onChange={(e) => setBootAmount(Number(e.target.value))}
                        className="w-full h-10 rounded-md border border-input bg-background px-3 text-sm"
                      >
                        <option value={10}>10</option>
                        <option value={50}>50</option>
                        <option value={100}>100</option>
                        <option value={250}>250</option>
                        <option value={500}>500</option>
                        <option value={1000}>1,000</option>
                      </select>
                    </div>
                  </div>
                  {tableMode === "private" && (
                    <div className="space-y-1">
                      <Label htmlFor="t-submode">Private Room Rules</Label>
                      <select
                        id="t-submode"
                        value={subMode}
                        onChange={(e) => setSubMode(e.target.value as typeof subMode)}
                        className="w-full h-10 rounded-md border border-input bg-background px-3 text-sm"
                      >
                        <option value="classic">Classic</option>
                        <option value="joker">Joker</option>
                        <option value="muflis">Muflis</option>
                        <option value="ak47">AK47</option>
                        <option value="999">999</option>
                        <option value="6patti">6 Patti</option>
                      </select>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-3">
                    <div className="space-y-1 flex-1">
                      <Label htmlFor="t-players">Max Players</Label>
                      <select
                        id="t-players"
                        value={maxPlayers}
                        onChange={(e) => setMaxPlayers(Number(e.target.value))}
                        className="w-full h-10 rounded-md border border-input bg-background px-3 text-sm"
                      >
                        {[2, 3, 4, 5, 6].map((n) => (
                          <option key={n} value={n}>{n} Players</option>
                        ))}
                      </select>
                    </div>
                    <label className="flex items-center gap-2 pt-5 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isPrivate || tableMode === "private"}
                        onChange={(e) => setIsPrivate(e.target.checked)}
                        className="accent-primary h-4 w-4"
                      />
                      Private Invite Code
                    </label>
                  </div>
                  <Button
                    type="submit"
                    disabled={createMutation.isPending}
                    className="w-full jsk-gold-gradient text-primary-foreground font-bold border-0"
                  >
                    {createMutation.isPending ? "Creating..." : "Create & Open Table"}
                  </Button>
                </form>
              </DialogContent>
            </Dialog>
          </div>
        </div>

        {/* Mode Filter Pills */}
        <div className="flex gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setSelectedMode("all")}
            className={cn(
              "shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition",
              selectedMode === "all"
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-muted-foreground hover:text-foreground",
            )}
          >
            All Modes
          </button>
          {lobby.modes.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setSelectedMode(m.id)}
              className={cn(
                "shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition",
                selectedMode === m.id
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              {m.name}
            </button>
          ))}
        </div>

        {/* Selected Mode Rules Banner */}
        {activeModeObj && (
          <div className="rounded-xl border border-primary/35 bg-emerald-deep/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-primary" />
                <h2 className="font-display text-base font-bold text-primary">{activeModeObj.name}</h2>
                <span className="text-xs text-muted-foreground">({activeModeObj.cards_per_player} cards • {activeModeObj.turn_seconds}s turn)</span>
              </div>
              <p className="mt-1 text-xs sm:text-sm text-foreground/90">{activeModeObj.description}</p>
            </div>
            {activeModeObj.id === "private" && (
              <Button
                size="sm"
                onClick={() => {
                  setTableMode("private");
                  setIsPrivate(true);
                  setCreateOpen(true);
                }}
                className="jsk-gold-gradient text-primary-foreground font-bold border-0 shrink-0"
              >
                Host Private Room
              </Button>
            )}
          </div>
        )}

        {/* Tables Grid */}
        {filteredTables.length === 0 ? (
          <div className="rounded-2xl border border-border bg-card p-8 text-center space-y-3">
            <p className="text-sm text-muted-foreground">No public tables currently open for this variation.</p>
            <Button
              onClick={() => setCreateOpen(true)}
              className="jsk-gold-gradient text-primary-foreground font-bold border-0"
            >
              Create One Now
            </Button>
          </div>
        ) : (
          <div data-testid="tp-table-row" className="-mx-1 flex snap-x gap-3.5 overflow-x-auto px-1 pb-3">
            {filteredTables.map((table) => {
              const poor = Boolean(user && profile && profile.chips < Number(table.min_entry_chips));
              return (
              <div
                key={table.id}
                className={cn("flex w-[11.5rem] shrink-0 snap-start flex-col overflow-hidden rounded-2xl border border-red-900/60 bg-gradient-to-b from-[#5a0f1a] to-[#2b070d] text-center shadow-lg transition hover:border-primary/60", poor && "opacity-60 grayscale")}
              >
                <div className="relative px-3 pt-3">
                  <button
                    type="button"
                    data-testid="tp-rules-info"
                    onClick={() => setRulesOpen(true)}
                    aria-label={`Rules. Chaal limit ${formatChips(table.chaal_limit)}, pot limit ${formatChips(table.pot_limit)}`}
                    title={`Chaal limit ${formatChips(table.chaal_limit)} · Pot limit ${formatChips(table.pot_limit)}`}
                    className="absolute right-2 top-2 grid h-5 w-5 place-items-center rounded-full bg-black/40 text-[11px] font-bold italic text-white/80"
                  >i</button>
                  <h3 className="font-display text-sm font-bold text-[#f1c85a]">{table.name}</h3>
                  <p className="mt-1 inline-flex items-center gap-1 text-[11px] text-white/70"><Users className="h-3 w-3" />{table.playerCount}/{table.max_players}</p>
                </div>
                <div className="mx-3 mt-3 rounded-xl border border-red-800/70 bg-black/25 py-4">
                  <p className="text-sm font-semibold text-white">Win Pot</p>
                  <p className="mt-1 flex items-center justify-center gap-1.5 text-2xl font-extrabold text-[#f1c85a]"><Coins className="h-5 w-5" aria-hidden />{formatChips(table.pot_limit)}</p>
                  <p className="text-[10px] uppercase tracking-wide text-white/60">coins</p>
                </div>
                <p className="my-3 flex justify-center gap-2 text-xs text-white/80">
                  <span>Min Req</span>
                  <span className="inline-flex items-center gap-1 font-bold text-white"><Coins className="h-3 w-3 text-[#f1c85a]" aria-hidden /><span data-testid="tier-entry">{formatChips(table.min_entry_chips)}</span> <span className="font-normal text-white/60">coins</span></span>
                </p>
                {poor && <div className="mt-2 px-2 mb-1 text-xs font-bold uppercase text-white">Low coins</div>}
                {poor && <div className="mt-2 px-2 mb-3"><NotEnoughCoins need={Number(table.min_entry_chips)} /></div>}
                <button
                  type="button"
                  disabled={poor}
                  aria-label={`Sit & Play, boot ${formatChips(table.boot_amount)}`}
                  onClick={() => {
                    if (!user) {
                      void navigate({ to: "/auth", search: { next: "/teenpatti", admin: false } });
                      return;
                    }
                    void navigate({ to: "/teenpatti/table/$tableId", params: { tableId: table.id } });
                  }}
                  className="mt-auto flex w-full items-center justify-center gap-2 bg-gradient-to-b from-[#3fcf4a] to-[#1f8f2c] py-2.5 text-base font-extrabold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.35)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span className="sr-only">Sit &amp; Play </span>
                  <span className="text-sm font-bold text-black/70">Boot</span>
                  <Coins className="h-4 w-4 text-[#f1c85a]" aria-hidden />
                  {formatChips(table.boot_amount)}
                </button>
              </div>
              );
            })}
          </div>
        )}
      </div>
    </TpShell>
  );
}