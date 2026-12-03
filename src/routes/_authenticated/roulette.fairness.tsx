import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { publicOptions } from "@/features/roulette/queries";
import { FairnessVerifier } from "@/components/roulette/FairnessVerifier";
import { pageHead } from "@/features/meta";
import { RlShell } from "@/components/roulette/RlShell";
import { PagePending, PageError } from "@/components/roulette/PageStates";
export const Route=createFileRoute("/_authenticated/roulette/fairness")({head:()=>pageHead("RNG Fairness Verification","Verify a recorded Roulette seed commitment and winning number independently."),loader:({context})=>context.queryClient.ensureQueryData(publicOptions),pendingComponent:PagePending,errorComponent:PageError,component:Page});
function Page(){const {data}=useSuspenseQuery(publicOptions);return <RlShell><div className="mx-auto max-w-4xl px-5 py-12"><h1 className="mb-7 font-display text-3xl text-primary">RNG Fairness Verification</h1><FairnessVerifier rounds={data.rounds}/></div></RlShell>;}
