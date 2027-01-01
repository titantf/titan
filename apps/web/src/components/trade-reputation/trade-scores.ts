/**
 * The trade score of players (#1695). The scores a page asks for within a
 * moment go in one request (`GET /api/market/reputation?players=`), never one
 * per row, like the levels (components/player/player-levels.ts).
 */
import type {
	Reputations,
	TradeReputation,
} from "@hype/contracts/trade-reputation";
import { REPUTATION_PLAYERS_MAX } from "@hype/contracts/trade-reputation-limits";
import { useQuery } from "@tanstack/react-query";

import { isAccount } from "@/components/player/player-levels";
import { api } from "@/lib/api-client";

const FRESH_MS = 10 * 60_000;
/** Rows of one page mount together; wait this long for the last of them. */
const GATHER_MS = 30;

interface Batch {
	answer: Promise<Reputations["players"]>;
	ids: Set<string>;
}

let open: Batch | null = null;

function openBatch(): Batch {
	const ids = new Set<string>();
	const batch: Batch = {
		answer: new Promise((resolve, reject) => {
			setTimeout(() => {
				if (open === batch) {
					open = null;
				}
				// Sorted: two visitors of one page ask for the same cached answer.
				api
					.get<Reputations>(
						`/api/market/reputation?players=${[...ids].sort().join(",")}`
					)
					.then(({ players }) => resolve(players), reject);
			}, GATHER_MS);
		}),
		ids,
	};
	return batch;
}

async function readScore(steamId: string): Promise<TradeReputation | null> {
	if (!open || open.ids.size >= REPUTATION_PLAYERS_MAX) {
		open = openBatch();
	}
	const { answer, ids } = open;
	ids.add(steamId);
	return (await answer)[steamId] ?? null;
}

export const tradeScoreKey = (steamId: string | null) =>
	["trade-score", steamId] as const;

/**
 * Undefined while it is read; null for a player without a profile. `initial`
 * is the answer a page already has from the server.
 */
export function useTradeScore(
	steamId: string | null | undefined,
	initial?: TradeReputation | null
): TradeReputation | null | undefined {
	const id = steamId && isAccount(steamId) ? steamId : null;
	const { data } = useQuery({
		enabled: id !== null,
		initialData: initial,
		queryFn: () => readScore(id ?? ""),
		queryKey: tradeScoreKey(id),
		// Decoration only: without an answer the row stays without a score.
		retry: false,
		staleTime: FRESH_MS,
	});
	return id ? data : null;
}
