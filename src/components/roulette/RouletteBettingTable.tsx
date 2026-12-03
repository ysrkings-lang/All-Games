import { useState } from "react";
import { useRouletteChips } from "@/components/site/SiteGate";
import { Button } from "@/components/ui/button";
import { insideBetOptions, insideBetLabel, type InsideMode } from "@/features/roulette/roulette-bet-layout";
import { getNumberColor, type RouletteBetInput, type RouletteBetType } from "@/features/roulette/roulette-engine";

const CHIPS = [1, 5, 10, 25, 50, 100] as const;



interface RouletteBettingTableProps {
  bets: RouletteBetInput[];
  selectedChip: number;
  onSelectChip: (val: number) => void;
  onAddBet: (bet: RouletteBetInput) => void;
  disabled: boolean;
  winningNumber: number | null;
}

const ROWS = [
  [3, 6, 9, 12, 15, 18, 21, 24, 27, 30, 33, 36],
  [2, 5, 8, 11, 14, 17, 20, 23, 26, 29, 32, 35],
  [1, 4, 7, 10, 13, 16, 19, 22, 25, 28, 31, 34],
];

export function RouletteBettingTable({
  bets,
  selectedChip,
  onSelectChip,
  onAddBet,
  disabled,
  winningNumber,
}: RouletteBettingTableProps) {
  const chips = useRouletteChips();
  const [insideMode, setInsideMode] = useState<InsideMode>("straight");

  function stakeForLabel(label: string) {
    return bets.filter((b) => b.betLabel === label).reduce((s, b) => s + b.stake, 0);
  }

  const [choice, setChoice] = useState(0);
  const options = insideBetOptions(insideMode);
  const chosen = options[choice] ?? options[0] ?? [0];
  function handleNumberClick(num: number) {
    if (disabled) return;
    const covered = insideBetOptions(insideMode).find(values => values.includes(num));
    if (!covered) return;
    onAddBet({ betType: insideMode, betLabel: insideBetLabel(insideMode, covered), numbers: covered, stake: selectedChip });
  }

  function placeOutside(betType: RouletteBetType, label: string) {
    if (disabled) return;
    onAddBet({ betType, betLabel: label, numbers: [], stake: selectedChip });
  }

  return (
    <div className="space-y-4">
      {/* Inside Bet Mode Selector */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Inside bet mode">
          {(
            [
              ["straight", "Straight (35:1)"],
              ["split", "Split (17:1)"],
              ["street", "Street (11:1)"],
              ["corner", "Corner (8:1)"],
              ["six_line", "Six Line (5:1)"],
            ] as const
          ).map(([mode, label]) => (
            <Button
              key={mode}
              type="button"
              disabled={disabled}
              onClick={() => { setInsideMode(mode); setChoice(0); }}
              aria-pressed={insideMode === mode}
              className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                insideMode === mode
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card text-foreground hover:border-primary/60"
              }`}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>

      {insideMode !== "straight" && <div className="flex flex-wrap items-end gap-3">
        <label className="field min-w-40 flex-1">{insideMode.replace("_", " ")} numbers
          <select aria-label="Inside bet numbers" value={choice} disabled={disabled} onChange={e => setChoice(Number(e.target.value))}>
            {options.map((numbers, i) => <option value={i} key={numbers.join("/")}>{numbers.join(" / ")}</option>)}
          </select>
        </label>
        <Button disabled={disabled} onClick={() => onAddBet({ betType: insideMode, betLabel: insideBetLabel(insideMode, chosen), numbers: chosen, stake: selectedChip })}>Place {insideMode.replace("_", " ")}</Button>
      </div>}
      {/* Scrollable Emerald Felt Betting Board */}
      <div className="royal-felt overflow-x-auto rounded-lg border-2 border-primary/40 p-3 shadow-inner">
        <div className="min-w-[600px] space-y-2">
          <div className="grid grid-cols-[54px_repeat(12,minmax(0,1fr))_58px] gap-1">
            {/* Zero pocket spanning 3 rows */}
            <Button
              type="button"
              disabled={disabled}
              onClick={() => handleNumberClick(0)}
              className={`row-span-3 flex flex-col items-center justify-center rounded-l-lg border border-primary/50 bg-roulette-green font-display text-lg font-bold text-foreground transition-transform hover:brightness-110 disabled:opacity-60 ${
                winningNumber === 0 ? "ring-2 ring-primary" : ""
              }`}
            >
              <span>0</span>
              {stakeForLabel("Straight #0") > 0 && (
                <span className="mt-1 rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-bold text-primary-foreground">
                  {stakeForLabel("Straight #0")}
                </span>
              )}
            </Button>

            {/* 3x12 Number Grid + 2:1 Columns */}
            {ROWS.map((row, rowIdx) => (
              <div key={rowIdx} className="contents">
                {row.map((num) => {
                  const color = getNumberColor(num);
                  const stake = stakeForLabel(`Straight #${num}`);
                  return (
                    <Button
                      key={num}
                      type="button"
                      disabled={disabled}
                      onClick={() => handleNumberClick(num)}
                      aria-label={`Bet on ${num}`}
                      className={`relative flex h-12 flex-col items-center justify-center rounded border border-primary/35 font-semibold text-foreground transition-transform hover:brightness-115 disabled:opacity-60 ${
                        color === "red" ? "bg-roulette-red" : "bg-roulette-black"
                      } ${winningNumber === num ? "ring-2 ring-primary brightness-125" : ""}`}
                    >
                      <span className="text-sm">{num}</span>
                      {stake > 0 && (
                        <span className="absolute -top-1.5 -right-1.5 rounded-full bg-primary px-1.5 text-[10px] font-bold text-primary-foreground shadow">
                          {stake}
                        </span>
                      )}
                    </Button>
                  );
                })}
                <Button
                  type="button"
                  disabled={disabled}
                  onClick={() =>
                    placeOutside(
                      rowIdx === 0 ? "column_3" : rowIdx === 1 ? "column_2" : "column_1",
                      rowIdx === 0 ? "Column 3 (2:1)" : rowIdx === 1 ? "Column 2 (2:1)" : "Column 1 (2:1)",
                    )
                  }
                  className="flex h-12 items-center justify-center rounded-r border border-primary/40 bg-background/40 text-xs font-semibold text-primary hover:bg-primary/20 disabled:opacity-60"
                >
                  2:1
                </Button>
              </div>
            ))}
          </div>

          {/* Dozens */}
          <div className="grid grid-cols-3 gap-1.5 pl-[58px] pr-[62px]">
            {(
              [
                ["dozen_1", "1st 12 (1–12)"],
                ["dozen_2", "2nd 12 (13–24)"],
                ["dozen_3", "3rd 12 (25–36)"],
              ] as const
            ).map(([type, label]) => {
              const s = stakeForLabel(label);
              return (
                <Button
                  key={type}
                  type="button"
                  disabled={disabled}
                  onClick={() => placeOutside(type, label)}
                  className="flex h-10 items-center justify-center gap-2 rounded border border-primary/40 bg-background/35 text-xs font-semibold text-foreground hover:bg-primary/20 disabled:opacity-60"
                >
                  <span>{label}</span>
                  {s > 0 && (
                    <span className="rounded-full bg-primary px-1.5 text-[10px] font-bold text-primary-foreground">
                      {s}
                    </span>
                  )}
                </Button>
              );
            })}
          </div>

          {/* Even-Money Outside Bets */}
          <div className="grid grid-cols-6 gap-1.5 pl-[58px] pr-[62px]">
            {(
              [
                ["low", "1–18", "bg-background/35"],
                ["even", "EVEN", "bg-background/35"],
                ["red", "RED", "bg-roulette-red"],
                ["black", "BLACK", "bg-roulette-black"],
                ["odd", "ODD", "bg-background/35"],
                ["high", "19–36", "bg-background/35"],
              ] as const
            ).map(([type, label, bgClass]) => {
              const s = stakeForLabel(label);
              return (
                <Button
                  key={type}
                  type="button"
                  disabled={disabled}
                  onClick={() => placeOutside(type, label)}
                  className={`flex h-10 items-center justify-center gap-1.5 rounded border border-primary/40 text-xs font-bold text-foreground hover:brightness-115 disabled:opacity-60 ${bgClass}`}
                >
                  <span>{label}</span>
                  {s > 0 && (
                    <span className="rounded-full bg-primary px-1.5 text-[10px] font-bold text-primary-foreground">
                      {s}
                    </span>
                  )}
                </Button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Gold-Edged Practice Chip Selector */}
      <div className="chip-selector flex flex-wrap items-center justify-between gap-3 border border-border bg-card p-3">
        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Select Practice Chip
        </span>
        <div className="flex flex-wrap items-center gap-2">
          {chips.map((val) => {
            const active = selectedChip === val;
            return (
              <Button
                key={val}
                type="button"
                disabled={disabled}
                aria-label={`Select ${val} chips`}
                aria-pressed={active}
                onClick={() => onSelectChip(val)}
                className={`flex h-11 w-11 items-center justify-center rounded-full border-2 border-dashed font-display text-xs font-bold transition-transform ${
                  active
                    ? "scale-110 border-primary bg-primary text-primary-foreground shadow-lg"
                    : "border-primary/60 bg-secondary text-foreground hover:scale-105"
                }`}
              >
                {val}
              </Button>
            );
          })}
        </div>
      </div>
    </div>
  );
}