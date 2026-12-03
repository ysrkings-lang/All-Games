import { useEffect, useRef } from "react";
import { computeLive, type GameApi, type Live } from "@/features/aviator/use-game";

const PW = 96;
const PH = 54;

function Plane() {
  return (
    <svg viewBox="0 0 96 54" width={PW} height={PH} aria-hidden="true">
      <path d="M9 31 L2 11 L13 11 L27 27 Z" className="fill-primary" />
      <path
        d="M6 34 C6 28 14 24 30 23 L70 20 C80 19.5 88 23 90 28 C88 33 80 36 70 36 L24 40 C14 41 6 39 6 34 Z"
        className="fill-primary"
      />
      <path d="M52 21.5 C56 15 66 14.5 71 20 Z" className="fill-gold" />
      <path d="M36 31 L64 30 L47 51 L33 51 Z" className="fill-primary brightness-75" />
      <path d="M12 35 L60 33" className="stroke-gold" strokeWidth="1.5" fill="none" />
      <ellipse cx="91" cy="28" rx="2.2" ry="17" className="fill-foreground/60 prop-spin" />
      <circle cx="90" cy="28" r="3" className="fill-gold" />
    </svg>
  );
}

export function FlightStage({ game, live }: { game: GameApi; live: Live }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const planeRef = useRef<HTMLDivElement>(null);
  const { stateRef, serverNow } = game;

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    const plane = planeRef.current;
    const ctx = canvas?.getContext("2d");
    if (!wrap || !canvas || !plane || !ctx) return;

    const css = getComputedStyle(document.documentElement);
    const red = css.getPropertyValue("--primary").trim() || "red";
    const line = css.getPropertyValue("--foreground").trim() || "white";
    let w = 0;
    let h = 0;
    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = rect.width;
      h = rect.height;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(wrap);
    resize();

    const padL = 24;
    const padB = 26;
    const pos = (p: number): [number, number] => [
      padL + p * Math.max(0, w - padL - PW - 12),
      h - padB - Math.pow(p, 1.6) * Math.max(0, h - padB - PH) * 0.45,
    ];

    let raf = 0;
    const frame = () => {
      const s = stateRef.current;
      const now = serverNow();
      const lv = computeLive(s, now);
      ctx.clearRect(0, 0, w, h);

      const drift = lv.phase === "running" ? (now / 30) % 40 : 0;
      ctx.globalAlpha = 0.05;
      ctx.strokeStyle = line;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = -drift; x < w; x += 40) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
      }
      for (let y = drift; y < h; y += 40) {
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;

      let px = padL;
      let py = h - padB;
      let angle = 0;
      let visible = true;
      const r = s?.round;
      if (r && (lv.phase === "running" || lv.phase === "crashed")) {
        const end = lv.phase === "crashed" && r.crashed_at ? r.crashed_at : now;
        const p = 1 - Math.exp(-Math.max(0, end - r.starts_at) / 4500);
        const [cx, cy] = pos(p);
        if (lv.phase === "running") {
          const bob = Math.sin(now / 450) * 5 * p;
          px = cx;
          py = cy + bob;
          angle = -(6 + 16 * (1 - p));
          ctx.beginPath();
          ctx.moveTo(padL, h - padB);
          for (let i = 1; i <= 40; i++) {
            const [x, y] = pos((p * i) / 40);
            ctx.lineTo(x, i === 40 ? y + bob : y);
          }
          ctx.strokeStyle = red;
          ctx.lineWidth = 4;
          ctx.lineCap = "round";
          ctx.stroke();
          ctx.lineTo(px, h - padB);
          ctx.closePath();
          ctx.globalAlpha = 0.2;
          ctx.fillStyle = red;
          ctx.fill();
          ctx.globalAlpha = 1;
        } else {
          const tc = Math.max(0, now - (r.crashed_at ?? now));
          px = cx + tc * 1.4;
          py = cy - tc * 0.5;
          angle = -24;
          visible = px < w + PW;
        }
      }
      plane.style.transform = `translate(${px}px, ${py - PH + 8}px) rotate(${angle}deg)`;
      plane.style.opacity =
        visible && (lv.phase === "running" || lv.phase === "crashed") ? "1" : "0";
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [stateRef, serverNow]);

  return (
    <div
      ref={wrapRef}
      className="stage-bg relative h-[250px] w-full overflow-hidden rounded-2xl border sm:h-[340px] lg:h-[420px]"
    >
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
      <div
        ref={planeRef}
        className="absolute top-0 left-0 origin-bottom-left opacity-0 drop-shadow-[0_6px_14px_rgb(0_0_0/0.6)] will-change-transform"
      >
        <Plane />
      </div>

      <div className="pointer-events-none absolute inset-x-0 top-0 flex h-[55%] flex-col items-center justify-center px-4 text-center">
        {live.phase === "loading" && (
          <p className="font-display text-lg text-muted-foreground">Connecting to the runway…</p>
        )}
        {live.phase === "betting" && (
          <div className="w-full max-w-xs">
            <p className="font-display text-sm tracking-[0.3em] text-muted-foreground uppercase">
              Place your bets
            </p>
            <p className="font-display mt-1 text-5xl font-bold tabular-nums" data-testid="countdown">
              {(live.msToStart / 1000).toFixed(1)}s
            </p>
            <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary"
                style={{ width: `${(1 - live.progress) * 100}%` }}
              />
            </div>
          </div>
        )}
        {live.phase === "running" && (
          <p
            className="font-display text-7xl font-bold tabular-nums drop-shadow-[0_0_30px_rgb(0_0_0/0.8)] sm:text-8xl"
            data-testid="multiplier"
          >
            {live.multiplier.toFixed(2)}x
          </p>
        )}
        {live.phase === "crashed" && (
          <div>
            <p className="font-display text-xl font-semibold tracking-[0.25em] text-primary uppercase">
              Flew away!
            </p>
            <p
              className="font-display text-7xl font-bold text-primary tabular-nums sm:text-8xl"
              data-testid="crash-point"
            >
              {live.multiplier.toFixed(2)}x
            </p>
          </div>
        )}
      </div>
      {live.phase === "betting" && (
        <div
          className="pointer-events-none absolute inset-x-0 bottom-2 flex flex-col items-center gap-0.5 sm:bottom-5"
          data-testid="stage-brand"
        >
          <p className="font-display text-[11px] font-semibold tracking-[0.22em] text-gold uppercase sm:text-sm">
            18+ only · Provably fair
          </p>
        </div>
      )}
    </div>
  );
}
