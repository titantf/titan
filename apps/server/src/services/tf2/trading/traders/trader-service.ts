// The head of a trader's page: who they are and how many live posts they
// have. A trader is known to the board through their visible posts; their
// posts themselves come from the browse lists filtered by owner. Public.

import type { PostKind, TraderPage } from "@hype/contracts/tf2-trading/posts";
import type { Tf2PostDoc } from "@hype/db";
import { Tf2TradePostModel } from "@hype/db";

import { notFound } from "../errors";
import { asFilter, LIVE_FILTER } from "../posts/post-store";
import { loadFaces, traderSummary } from "../posts/present";

function countLive(ownerId: unknown, kind: PostKind): Promise<number> {
	return Tf2TradePostModel.countDocuments(
		asFilter<Tf2PostDoc>({ hidden: false, kind, ownerId, status: LIVE_FILTER })
	);
}

/** The trader with this Steam id; 404 when they have no visible post. */
export async function traderPage(steamId: string): Promise<TraderPage> {
	const latest = await Tf2TradePostModel.findOne(
		asFilter<Tf2PostDoc>({ hidden: false, ownerSteamId: steamId })
	)
		.sort("-bumpedAt -_id")
		.lean<Tf2PostDoc>();
	if (!latest) {
		throw notFound("Trader");
	}
	const [liveListings, liveClassifieds, traders] = await Promise.all([
		countLive(latest.ownerId, "listing"),
		countLive(latest.ownerId, "classified"),
		loadFaces([latest.ownerId]),
	]);
	return {
		liveClassifieds,
		liveListings,
		trader: traderSummary(latest.ownerId, latest.ownerSteamId, traders),
	};
}
