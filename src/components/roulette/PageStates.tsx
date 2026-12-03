import { useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
export function PagePending() { return <div role="status" className="mx-auto max-w-5xl px-5 py-20 text-muted-foreground">Loading Royal European Roulette…</div>; }
export function PageError({ error, reset }: ErrorComponentProps) {
 const router = useRouter();
 return <div role="alert" className="mx-auto max-w-xl px-5 py-16"><h1 className="font-display text-2xl text-primary">Unable to load this page</h1><p className="my-4 text-sm text-muted-foreground">{error instanceof Error ? error.message : "Please try again."}</p><Button onClick={() => { void router.invalidate(); reset(); }}>Try again</Button></div>;
}
