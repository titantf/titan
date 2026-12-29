// Built-in weddings (#764): the writers behind titan-chat's `!marry`,
// `!proposals`, `!revoke` and `!divorce` (game events social.propose,
// social.accept, social.decline, social.cancelProposal, social.divorce) and
// the `couple:*` counters. Mongo `Marriage` and `MarriageProposal` are the
// only source of truth: /couples, the profile couple card and the in-game
// `!couples` menu read them (couples.ts). Every writer runs inside the game
// event transaction.
import {
	ActivityModel,
	MarriageModel,
	MarriageProposalModel,
	type mongoose,
	ProfileModel,
} from "@hype/db";
import type { WeddingOutcome } from "@hype/game-contract";

import type { ObjectId } from "./db";

type ClientSession = mongoose.ClientSession;

/** A player of a wedding: SteamID64, account and display name. */
export interface WeddingPlayer {
	name: string;
	steamId: string;
	userId?: ObjectId | null;
}

const opts = (session?: ClientSession | null) => (session ? { session } : {});

function involving(steamIds: string[]) {
	return {
		$or: [
			{ sourceSteamId: { $in: steamIds } },
			{ targetSteamId: { $in: steamIds } },
		],
	};
}

const isMarried = async (
	steamId: string,
	session?: ClientSession | null
): Promise<boolean> =>
	(await MarriageModel.exists(involving([steamId])).session(
		session ?? null
	)) !== null;

/** The couple's key in the activity feed (both SteamIDs, sorted). */
export const pairKey = (a: string, b: string): string =>
	[a, b].sort().join(":");

/** A couple is announced once per this window (a repeat wedding is not news). */
const WEDDING_REPEAT_MS = 24 * 3_600_000;

/**
 * One public `social.wedding` activity entry (the activity feed and, through
 * the activity bridge, the `marriage` feed post). A repeat of the same couple
 * within 24 h is not posted again.
 */
export async function postWeddingActivity(input: {
	accepter: WeddingPlayer;
	at: Date;
	proposer: WeddingPlayer;
	server: string;
	session?: ClientSession | null;
}): Promise<boolean> {
	const { accepter, at, proposer, session } = input;
	const refId = pairKey(accepter.steamId, proposer.steamId);
	const recent = await ActivityModel.exists({
		createdAt: { $gt: new Date(at.getTime() - WEDDING_REPEAT_MS) },
		refId,
		type: "social.wedding",
	}).session(session ?? null);
	if (recent) {
		return false;
	}
	await ActivityModel.create(
		[
			{
				actorId: accepter.userId ?? undefined,
				createdAt: at,
				payload: {
					accepter: { name: accepter.name, steamId: accepter.steamId },
					proposer: { name: proposer.name, steamId: proposer.steamId },
					server: input.server,
				},
				refId,
				refType: "couple",
				type: "social.wedding",
				visibility: "public",
			},
		],
		opts(session)
	);
	return true;
}

/** The player's display name and account, or null when unknown. */
export async function weddingPlayer(
	steamId: string,
	session?: ClientSession | null
): Promise<WeddingPlayer | null> {
	const profile = await ProfileModel.findOne(
		{ steamId },
		{ name: 1, steamId: 1, userId: 1 },
		opts(session)
	).lean<{ name?: string; steamId: string; userId?: ObjectId }>();
	return profile
		? { name: profile.name ?? "", steamId, userId: profile.userId ?? null }
		: null;
}

/** Marry `proposer` (partner 1) and `accepter` (partner 2); both must be unmarried. */
async function marry(input: {
	accepter: WeddingPlayer;
	at: Date;
	proposer: WeddingPlayer;
	server: string;
	session?: ClientSession | null;
}): Promise<void> {
	const { accepter, at, proposer, session } = input;
	await MarriageProposalModel.deleteMany(
		involving([proposer.steamId, accepter.steamId]),
		opts(session)
	);
	await MarriageModel.create(
		[
			{
				score: 0,
				seconds: 0,
				since: at,
				sourceSteamId: proposer.steamId,
				sourceUserId: proposer.userId ?? undefined,
				targetSteamId: accepter.steamId,
				targetUserId: accepter.userId ?? undefined,
			},
		],
		opts(session)
	);
	await postWeddingActivity(input);
}

/**
 * `!marry`: `proposer` proposes to `partner`. A player keeps one open
 * proposal (a new one replaces the older). When `partner` had proposed to
 * `proposer` already, they are married at once (`accepted`).
 */
export async function proposeMarriage(input: {
	at: Date;
	partner: WeddingPlayer;
	proposer: WeddingPlayer;
	server: string;
	session?: ClientSession | null;
}): Promise<WeddingOutcome> {
	const { partner, proposer, session } = input;
	if (await isMarried(proposer.steamId, session)) {
		return "married";
	}
	if (await isMarried(partner.steamId, session)) {
		return "partnerMarried";
	}
	const theirs = await MarriageProposalModel.exists({
		sourceSteamId: partner.steamId,
		targetSteamId: proposer.steamId,
	}).session(session ?? null);
	if (theirs) {
		await marry({ ...input, accepter: proposer, proposer: partner });
		return "accepted";
	}
	const mine = await MarriageProposalModel.findOne(
		{ sourceSteamId: proposer.steamId },
		{ targetSteamId: 1 },
		opts(session)
	).lean<{ targetSteamId: string }>();
	if (mine?.targetSteamId === partner.steamId) {
		return "duplicate";
	}
	await MarriageProposalModel.deleteMany(
		{ sourceSteamId: proposer.steamId },
		opts(session)
	);
	await MarriageProposalModel.create(
		[
			{
				sourceSteamId: proposer.steamId,
				sourceUserId: proposer.userId ?? undefined,
				targetSteamId: partner.steamId,
				targetUserId: partner.userId ?? undefined,
			},
		],
		opts(session)
	);
	return "ok";
}

/** `!proposals` → Accept: `accepter` takes the open proposal of `proposer`. */
export async function acceptProposal(input: {
	accepter: WeddingPlayer;
	at: Date;
	proposer: WeddingPlayer;
	server: string;
	session?: ClientSession | null;
}): Promise<WeddingOutcome> {
	const { accepter, proposer, session } = input;
	const proposal = await MarriageProposalModel.exists({
		sourceSteamId: proposer.steamId,
		targetSteamId: accepter.steamId,
	}).session(session ?? null);
	if (!proposal) {
		return "noProposal";
	}
	if (await isMarried(accepter.steamId, session)) {
		return "married";
	}
	if (await isMarried(proposer.steamId, session)) {
		// A stale proposal of someone who married since.
		await MarriageProposalModel.deleteOne({ _id: proposal._id }, opts(session));
		return "partnerMarried";
	}
	await marry(input);
	return "ok";
}

/** `!proposals` → Decline: removes the proposal of `proposerSteamId` to `steamId`. */
export async function declineProposal(
	steamId: string,
	proposerSteamId: string,
	session?: ClientSession | null
): Promise<WeddingOutcome> {
	const { deletedCount } = await MarriageProposalModel.deleteOne(
		{ sourceSteamId: proposerSteamId, targetSteamId: steamId },
		opts(session)
	);
	return deletedCount > 0 ? "ok" : "noProposal";
}

/** `!revoke`: takes back `steamId`'s open proposal. */
export async function cancelProposal(
	steamId: string,
	session?: ClientSession | null
): Promise<WeddingOutcome> {
	const { deletedCount } = await MarriageProposalModel.deleteMany(
		{ sourceSteamId: steamId },
		opts(session)
	);
	return deletedCount > 0 ? "ok" : "noProposal";
}

/**
 * What a block ends in weddings: a proposal between two players when one
 * blocks the other (../social/blocks.ts), both ways. A marriage stays, only
 * `!divorce` ends it. Matched by SteamID: older rows carry no account.
 */
export async function endProposals(a: ObjectId, b: ObjectId): Promise<void> {
	const profiles = await ProfileModel.find(
		{ userId: { $in: [a, b] } },
		{ steamId: 1 }
	).lean<{ steamId: string }[]>();
	const both = { $in: profiles.map((p) => p.steamId) };
	await MarriageProposalModel.deleteMany({
		sourceSteamId: both,
		targetSteamId: both,
	});
}

/**
 * `!divorce`: removes `player`'s marriage and posts one public
 * `social.divorce` activity entry. False when no marriage is recorded.
 */
export async function divorce(input: {
	at: Date;
	player: WeddingPlayer;
	server: string;
	session?: ClientSession | null;
}): Promise<{ removed: boolean }> {
	const { at, player, session } = input;
	const row = await MarriageModel.findOneAndDelete(
		involving([player.steamId]),
		opts(session)
	).lean<{ sourceSteamId: string; targetSteamId: string }>();
	if (!row) {
		return { removed: false };
	}
	const partnerId =
		row.sourceSteamId === player.steamId
			? row.targetSteamId
			: row.sourceSteamId;
	const partner = await weddingPlayer(partnerId, session);
	await ActivityModel.create(
		[
			{
				actorId: player.userId ?? undefined,
				createdAt: at,
				payload: {
					partner: { name: partner?.name ?? "", steamId: partnerId },
					player: { name: player.name, steamId: player.steamId },
					server: input.server,
				},
				refId: pairKey(player.steamId, partnerId),
				refType: "couple",
				type: "social.divorce",
				visibility: "public",
			},
		],
		opts(session)
	);
	return { removed: true };
}

/**
 * An account that is deleted (../core/account-data/delete.ts) takes its
 * marriage and its open proposals along, so the partner is free again. Nothing
 * is posted: no line may name a deleted player. Rows with an empty side are
 * what earlier deletions left behind; they go too, whoever is deleted now.
 */
export async function eraseWeddings(
	steamId: string
): Promise<{ marriages: number; proposals: number }> {
	const gone = involving([steamId, ""]);
	const [marriages, proposals] = await Promise.all([
		MarriageModel.deleteMany(gone),
		MarriageProposalModel.deleteMany(gone),
	]);
	return {
		marriages: marriages.deletedCount,
		proposals: proposals.deletedCount,
	};
}

/** `couple:*` counters: adds score and seconds together to `steamId`'s marriage. */
export async function addCoupleProgress(
	steamId: string,
	add: { score: number; seconds: number },
	session?: ClientSession | null
): Promise<boolean> {
	const inc: Record<string, number> = {};
	if (add.score > 0) {
		inc.score = Math.floor(add.score);
	}
	if (add.seconds > 0) {
		inc.seconds = Math.floor(add.seconds);
	}
	if (Object.keys(inc).length === 0) {
		return false;
	}
	const { matchedCount } = await MarriageModel.updateOne(
		involving([steamId]),
		{ $inc: inc },
		opts(session)
	);
	return matchedCount > 0;
}
