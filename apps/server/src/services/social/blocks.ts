// Blocking other players (#216): block, unblock, status and the block list in
// settings. What a block hides and refuses lives in ./block-checks.ts.
// Blocking removes the follows between the two players, both ways, so the
// blocked player leaves the blocker's Following feed and followers list, and
// ends the friend requests, the party and guild invites and the marriage
// proposals between them.
import {
	BLOCK_MAX,
	type BlockListPage,
	type BlockStatus,
} from "@hype/contracts/blocks";
import {
	BLOCKS_SIGNAL,
	BlockModel,
	ChatSignalModel,
	ConversationModel,
	FollowModel,
	type mongoose,
} from "@hype/db";
import { createdIsoOf } from "@hype/db/lib/created-at";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { cursorFilter, cursorPage } from "@hype/db/lib/pagination";
import { log } from "evlog";

import { endProposals } from "../chat/weddings";
import { endGuildInvites } from "../guilds/blocked";
import { endPartyAsks } from "../servers/party/blocked";
import { type AuthorSummary, loadAuthors } from "./authors";
import { SocialError } from "./errors";
import { userBySteamId } from "./follows";
import { clearFriendRequestBell, quietly } from "./friend-notices";
import { countUnfollows } from "./profile-insights/unfollows";

type ObjectId = mongoose.Types.ObjectId;

interface BlockRow {
	_id: ObjectId;
	blockedId: ObjectId;
	createdAt: Date;
}

export async function blockStatus(
	viewerId: ObjectId,
	steamId: string
): Promise<BlockStatus> {
	const target = await userBySteamId(steamId);
	const blocked = await BlockModel.exists({
		blockedId: target.userId,
		blockerId: viewerId,
	});
	return { blocked: Boolean(blocked), steamId: target.steamId };
}

const blockLimitReached = () =>
	new SocialError(
		409,
		"BLOCK_LIMIT",
		`You can block at most ${BLOCK_MAX} players.`
	);

/** Writes the block unless it exists. Throws BLOCK_LIMIT. */
async function insertBlock(blockerId: ObjectId, blockedId: ObjectId) {
	const pair = { blockedId, blockerId };
	if (await BlockModel.exists(pair)) {
		return;
	}
	if ((await BlockModel.countDocuments({ blockerId })) >= BLOCK_MAX) {
		throw blockLimitReached();
	}
	await BlockModel.updateOne(
		pair,
		{ $setOnInsert: { createdAt: new Date() } },
		{ upsert: true }
	).catch((error: unknown) => {
		// A block sent at the same moment already inserted it.
		if (!isDuplicateKeyError(error)) {
			throw error;
		}
	});
}

/**
 * Blocks, then ends what was open between the two. That part runs for a block
 * that exists too: a call that broke off after the block left it undone, and
 * pressing Block again has to finish it (#6663).
 */
async function addBlock(blockerId: ObjectId, blockedId: ObjectId) {
	await insertBlock(blockerId, blockedId);
	const between = {
		$or: [
			{ followeeId: blockedId, followerId: blockerId },
			{ followeeId: blockerId, followerId: blockedId },
		],
	};
	const follows = await FollowModel.find(
		between,
		"createdAt followeeId"
	).lean();
	await FollowModel.deleteMany(between);
	await countUnfollows(follows);
	await Promise.all([
		endPartyAsks(blockerId, blockedId),
		endGuildInvites(blockerId, blockedId),
		endProposals(blockerId, blockedId),
		quietly(clearFriendRequestBell(blockerId, blockedId)),
		quietly(clearFriendRequestBell(blockedId, blockerId)),
	]);
}

/**
 * Tell the viewer's open chats (services/chat/live), on every API process,
 * that their blocks changed. The block stands without it: a chat opened later
 * reads the blocks itself.
 */
async function signalBlocks(userId: ObjectId): Promise<void> {
	try {
		await ChatSignalModel.create({ kind: BLOCKS_SIGNAL, userId });
	} catch (error) {
		log.warn({
			action: "social.blocks",
			error: error instanceof Error ? error.message : undefined,
			phase: "chat-signal",
		});
	}
}

/**
 * Tell the open private conversation of both players that who may write in it
 * changed (the live topic `messages` follows its rows). The block stands
 * without it: the server refuses the message either way.
 */
async function signalConversation(a: ObjectId, b: ObjectId): Promise<void> {
	try {
		await ConversationModel.updateMany(
			{
				$or: [
					{ partnerId: b, userId: a },
					{ partnerId: a, userId: b },
				],
			},
			{ $set: { blocksAt: new Date() } }
		);
	} catch (error) {
		log.warn({
			action: "social.blocks",
			error: error instanceof Error ? error.message : undefined,
			phase: "conversation-signal",
		});
	}
}

/** Block (`blocked: true`) or unblock a player. Idempotent. */
export async function setBlock(
	viewerId: ObjectId,
	steamId: string,
	blocked: boolean
): Promise<BlockStatus> {
	const target = await userBySteamId(steamId);
	if (target.userId.equals(viewerId)) {
		throw new SocialError(
			400,
			"CANNOT_BLOCK_SELF",
			"You can't block yourself."
		);
	}
	if (blocked) {
		await addBlock(viewerId, target.userId);
	} else {
		await BlockModel.deleteOne({
			blockedId: target.userId,
			blockerId: viewerId,
		});
	}
	await Promise.all([
		signalBlocks(viewerId),
		signalConversation(viewerId, target.userId),
	]);
	return { blocked, steamId: target.steamId };
}

/** One page of the viewer's block list, newest block first. */
export async function listBlocks(
	viewerId: ObjectId,
	page: { cursor?: string; limit: number }
): Promise<BlockListPage<AuthorSummary>> {
	const docs = await BlockModel.find({
		blockerId: viewerId,
		...cursorFilter(page.cursor, "createdAt", -1),
	})
		.sort({ createdAt: -1, _id: -1 })
		.limit(page.limit + 1)
		.lean<BlockRow[]>();
	const rows = cursorPage(docs, page.limit, (d) => ({
		id: d._id,
		v: d.createdAt,
	}));
	const cards = await loadAuthors(rows.items.map((r) => r.blockedId));
	const items = rows.items.flatMap((row) => {
		const player = cards.get(String(row.blockedId));
		// A deleted account keeps no profile: leave its row out.
		return player ? [{ player, since: createdIsoOf(row) }] : [];
	});
	return { items, nextCursor: rows.nextCursor };
}
