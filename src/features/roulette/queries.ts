import { queryOptions } from "@tanstack/react-query";
import { getRoulettePublic } from "./roulette.functions";
export const publicOptions = queryOptions({ queryKey: ["roulette-public"], queryFn: () => getRoulettePublic(), staleTime: 5000 });
