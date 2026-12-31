// Tells the boosters of a server that it reached a new level (titantf/titan#6311),
// once: the level it was last seen at is kept in a row, changed in the same
// transaction as the messages. Of two boosts placed at the same moment one run
// gets there first; the other finds the new level in the row and says nothing.
import {
	serverBoostLevel,
	serverBoostMode,
	serverBoostPerks,
} from "@hype/contracts/server-boosts-rules";
import {
	GameServerModel,
	type mongoose,
	ServerBoostLevelModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";
import { log } from "evlog";

import { notify } from "../../core/notifications";
import { cleanHostname } from "../format";
import { loadLive } from "../live-state/store";
import { LISTED_SERVERS } from "../servers-live";
import { countingBoosts } from "./active";

type ObjectId = mongoose.Types.ObjectId;

interface LevelNode {
	_id: ObjectId;
	address: string;
	alias?: string | null;
	tags?: string[] | null;
}

interface LevelChange {
	boosts: number;
	from: number;
	level: number;
	server: string;
}

/** The change of this server's level since it was last seen; null without one. */
async function settleOne(node: LevelNode): Promise<LevelChange | null> {
	const live = (await loadLive([node._id])).get(String(node._id));
	const server =
		cleanHostname(live?.hostname ?? "") ||
		cleanHostname(node.alias ?? "") ||
		node.address;
	return await withTransaction(async (session) => {
		const row = await ServerBoostLevelModel.findOne({ serverId: node._id })
			.session(session)
			.lean();
		// Read after the row: a boost placed since the run began has set the level
		// already. Without it the level would fall, and rise again with a message.
		const now = new Date();
		const boosts = await countingBoosts([node._id], now);
		const level = serverBoostLevel(boosts.length);
		const from = row?.level ?? 0;
		if (level === from) {
			return null;
		}
		if (row) {
			await ServerBoostLevelModel.updateOne(
				{ _id: row._id },
				{ $set: { changedAt: now, level } },
				{ session }
			);
		} else {
			await ServerBoostLevelModel.create(
				[{ changedAt: now, level, serverId: node._id }],
				{ session }
			);
		}
		if (level > from) {
			const perks = serverBoostPerks(
				level,
				serverBoostMode(live?.map ?? "", node.tags ?? [])
			);
			for (const recipientId of new Set(boosts.map(({ userId }) => userId))) {
				// biome-ignore lint/performance/noAwaitInLoops: one session, one query at a time
				await notify(
					{
						category: "system",
						href: `/servers/${node._id}`,
						message: `Your boost got it there. New: ${perks.join(". ")}.`,
						recipientId,
						title: `${server} is Level ${level} now`,
						type: "boost.level",
					},
					session
				);
			}
		}
		return { boosts: boosts.length, from, level, server };
	});
}

/**
 * Looks at the level of `serverIds`, or of every listed server, and tells the
 * boosters of one that went up. Placing or taking off a boost calls it; the
 * `server-boost-levels` job does for boosts that fell asleep or woke.
 */
export async function settleServerBoostLevels(
	serverIds?: readonly ObjectId[]
): Promise<LevelChange[]> {
	const nodes = await GameServerModel.find({
		...LISTED_SERVERS,
		...(serverIds ? { _id: { $in: [...serverIds] } } : {}),
	})
		.select({ address: 1, alias: 1, tags: 1 })
		.lean<LevelNode[]>();
	const changes: LevelChange[] = [];
	for (const node of nodes) {
		const settle = () => settleOne(node);
		// biome-ignore lint/performance/noAwaitInLoops: a handful of servers, one transaction each
		const change = await settle().catch((error: unknown) => {
			// Two first runs: the second one finds the row of the first.
			if (isDuplicateKeyError(error)) {
				return settle();
			}
			throw error;
		});
		if (change) {
			changes.push(change);
			// Not as `level`: that is the logger's own field, and a number in it throws.
			const { level: to, ...rest } = change;
			log.info({ action: "server_boost.level", ...rest, to });
		}
	}
	return changes;
}
