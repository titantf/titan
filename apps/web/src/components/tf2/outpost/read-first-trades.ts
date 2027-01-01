import type { CursorPage } from "@hype/contracts/pagination";
import type { Listing } from "@hype/contracts/tf2-trading";
import { TF2_TRADING_API_PATH } from "@hype/contracts/tf2-trading/path";
import type { TradePostPage } from "@hype/contracts/trade-posts";
import type { Reputations } from "@hype/contracts/trade-reputation";
import { REPUTATION_PLAYERS_MAX } from "@hype/contracts/trade-reputation-limits";

import { apiGet } from "@/lib/api";
import { optionalRead } from "@/lib/optional-read";

import type { FirstAnswers } from "./first-trades";

/** The page waits this long for the lists, and then for the scores. */
const LISTS_MS = 800;
const SCORES_MS = 400;

/** The open trades of both kinds and their traders' scores, for the first HTML. */
export async function readFirstTrades(): Promise<FirstAnswers> {
	const [trades, posts] = await Promise.all([
		optionalRead(
			apiGet<CursorPage<Listing>>(`${TF2_TRADING_API_PATH}/listings`),
			LISTS_MS
		),
		optionalRead(apiGet<TradePostPage>("/api/market/posts"), LISTS_MS),
	]);
	const traders = new Set([
		...(trades?.items ?? []).map((trade) => trade.owner.steamId),
		...(posts?.items ?? []).map((post) => post.user.steamId),
	]);
	const players = [...traders]
		.filter(Boolean)
		.slice(0, REPUTATION_PLAYERS_MAX)
		.sort()
		.join(",");
	const scores = players
		? await optionalRead(
				apiGet<Reputations>("/api/market/reputation", { players }),
				SCORES_MS
			)
		: null;
	return { posts, scores, trades };
}
