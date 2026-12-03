import { useState } from "react";
import { deriveWinningNumberFromSeeds, sha256Hex, getNumberColor } from "@/features/roulette/roulette-engine";
import { Button } from "@/components/ui/button";
type Round = { id: string; round_number: number; server_seed: string; server_seed_hash: string; client_seed: string; nonce: number; winning_number: number; rng_version: number };
export function FairnessVerifier({ rounds = [] }: { rounds?: Round[] }) {
 const [seed,setSeed]=useState(""),[client,setClient]=useState(""),[nonce,setNonce]=useState("1"),[version,setVersion]=useState(2),[expected,setExpected]=useState<Round|null>(null),[result,setResult]=useState(""),[busy,setBusy]=useState(false);
 return <div className="max-w-3xl space-y-6"><p className="text-sm leading-7 text-muted-foreground">A seed hash is committed before bets lock. New rounds use SHA-256 with rejection sampling for equal probability across all 37 pockets. Each completed round reveals the seed; verification confirms the hash and outcome. This is not an independent regulatory certification.</p>
 <form className="space-y-4" onSubmit={async e=>{e.preventDefault();setBusy(true);try{const hash=await sha256Hex(seed.trim()),number=await deriveWinningNumberFromSeeds(seed.trim(),client.trim(),Number(nonce),version);const matched=!expected||(hash===expected.server_seed_hash&&number===expected.winning_number);setResult(`${matched?"Verified":"Mismatch"}: ${number} ${getNumberColor(number).toUpperCase()} · SHA-256 ${hash}`);}catch{setResult("Unable to verify these values.");}finally{setBusy(false);}}}>
 {rounds.length>0&&<label className="field">Completed round<select aria-label="Completed round" defaultValue="" onChange={e=>{const r=rounds.find(x=>x.id===e.target.value);if(!r)return;setExpected(r);setSeed(r.server_seed);setClient(r.client_seed);setNonce(String(r.nonce));setVersion(r.rng_version);setResult("");}}><option value="">Select a recorded round</option>{rounds.map(r=><option key={r.id} value={r.id}>Round #{r.round_number} · {r.winning_number}</option>)}</select></label>}
 <label className="field">Server seed<input required aria-label="Server seed" value={seed} onChange={e=>{setSeed(e.target.value);setExpected(null);}} /></label>
 <div className="grid gap-4 sm:grid-cols-2"><label className="field">Client seed<input required aria-label="Client seed" value={client} onChange={e=>setClient(e.target.value)}/></label><label className="field">Nonce<input required type="number" min="0" aria-label="Nonce" value={nonce} onChange={e=>setNonce(e.target.value)}/></label></div>
 <label className="field">Algorithm<select aria-label="Algorithm" value={version} onChange={e=>setVersion(Number(e.target.value))}><option value={2}>Version 2 · unbiased rejection sampling</option><option value={1}>Version 1 · legacy modulo mapping</option></select></label>
 <Button disabled={busy} type="submit">{busy?"Verifying…":"Verify Round Outcome"}</Button>
 {result&&<p role="status" className="break-all border-l-2 border-primary pl-4 text-sm text-primary">{result}</p>}
 </form></div>;
}
