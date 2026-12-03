import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { publicOptions } from "@/features/roulette/queries";
import { pageHead } from "@/features/meta";
import { RlShell } from "@/components/roulette/RlShell";
import { RecordTable, Metric, dateText } from "@/components/roulette/RecordTable";
import { PagePending, PageError } from "@/components/roulette/PageStates";
export const Route=createFileRoute("/_authenticated/roulette/history")({head:()=>pageHead("Winning Number History","Immutable European Roulette outcomes and recent colour frequencies."),loader:({context})=>context.queryClient.ensureQueryData(publicOptions),pendingComponent:PagePending,errorComponent:PageError,component:Page});
function Page(){const {data}=useSuspenseQuery(publicOptions);return <RlShell><div className="mx-auto max-w-6xl space-y-7 px-5 py-12"><h1 className="font-display text-3xl text-primary">Winning Number History</h1><div className="grid grid-cols-2 gap-5 sm:grid-cols-4"><Metric label="Recent rounds" value={data.rounds.length}/><Metric label="Red" value={data.rounds.filter(r=>r.winning_color==='red').length}/><Metric label="Black" value={data.rounds.filter(r=>r.winning_color==='black').length}/><Metric label="Green zero" value={data.rounds.filter(r=>r.winning_number===0).length}/></div><RecordTable headings={["Round","Number","Colour","Completed"]} rows={data.rounds.map(r=>[`#${r.round_number}`,r.winning_number,r.winning_color,dateText(r.completed_at??r.created_at)])}/><p className="text-xs text-muted-foreground">Latest 100 completed rounds. Past outcomes do not predict future spins.</p></div></RlShell>;}
