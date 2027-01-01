// Custom emotes: catalogue, creation (with per-user limit), deletion, favourites.
// A player's new emote waits for staff: ./emote-approval.ts.
import { hasRole } from "@hype/auth/role-rank";
import type {
	CreatedEmote,
	EmoteItem,
	EmoteQuota,
	FavouriteResponse,
} from "@hype/contracts/chat";
import {
	ChatQuotaLockModel,
	EMOTE_APPROVED,
	EMOTE_NAME_COLLATION,
	EMOTE_WAITING,
	EmoteFavouriteModel,
	EmoteModel,
	type mongoose,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction } from "../admin/logs";
import { invalidateEmoteCache } from "../core/format";
import { type ChatAuthor, loadAuthors } from "./authors";
import { ObjectId } from "./db";
import { ChatError, isDuplicateKeyError } from "./errors";
import {
	EMOTE_DELETE_WINDOW_MS,
	EMOTE_NAME_RE,
	emoteLimitFor,
	extractEmoteNames,
} from "./format";

/** The signed-in user acting on chat resources. */
export interface ChatActor {
	/** Display name, for the staff log (routes set it; tests may leave it out). */
	name?: string | null;
	plusUntil?: Date | null;
	role?: string | null;
	steamId: string;
	userId: string;
}

export type EmoteListItem = EmoteItem<Date>;
export type { EmoteQuota } from "@hype/contracts/chat";

const EMOTE_LOCK_KEY = "emote.create";

/** 409 ChatError wrapping a duplicate-key error. */
const conflictFrom = (cause: unknown, code: string, message: string) =>
	new ChatError(409, code, message, { cause });

const toObjectId = (id: string): ObjectId => new ObjectId(id);

/** Emote quota of a user (legacy "My Emotes (n/5|100)"). */
export async function emoteQuota(actor: ChatActor): Promise<EmoteQuota> {
	const used = await EmoteModel.countDocuments({
		creatorId: toObjectId(actor.userId),
	});
	return { limit: emoteLimitFor(actor), used };
}

interface EmoteRow {
	_id: ObjectId;
	createdAt: Date;
	creatorId?: ObjectId;
	description?: string;
	image: string;
	name: string;
	steamId: string;
}

/**
 * How many people favourited each emote, in one read of the index. A lookup
 * per emote asked the database once for every emote there is (#5309).
 */
async function favouriteCounts(): Promise<Map<string, number>> {
	const rows = await EmoteFavouriteModel.aggregate<{
		_id: ObjectId;
		n: number;
	}>([
		// The sort lets the group read the emoteId index and no documents.
		{ $sort: { emoteId: 1 } },
		{ $group: { _id: "$emoteId", n: { $sum: 1 } } },
	]);
	return new Map(rows.map(({ _id, n }) => [String(_id), n]));
}

/**
 * The emotes of `match`, most favourited first (legacy ORDER BY favourites
 * DESC), with the viewer's favourite state.
 */
async function emoteItems(
	match:
		| typeof EMOTE_APPROVED
		| (typeof EMOTE_WAITING & { creatorId?: ObjectId }),
	viewer: ChatActor | null
): Promise<EmoteListItem[]> {
	// Oldest first: emotes with as many favourites keep that order.
	const found = await EmoteModel.find(match)
		.sort({ createdAt: 1, _id: 1 })
		.lean<EmoteRow[]>();
	if (found.length === 0) {
		return [];
	}
	const [counts, mineFavs, authors] = await Promise.all([
		favouriteCounts(),
		viewer
			? EmoteFavouriteModel.find({ userId: toObjectId(viewer.userId) })
					.select("emoteId createdAt")
					.lean<{ createdAt: Date; emoteId: ObjectId }[]>()
			: [],
		loadAuthors(found.map((r) => r.steamId)),
	]);
	const rows = found
		.map((r) => ({ ...r, favourites: counts.get(String(r._id)) ?? 0 }))
		.toSorted((x, y) => y.favourites - x.favourites);
	const favAt = new Map(mineFavs.map((f) => [String(f.emoteId), f.createdAt]));
	return rows.map((r) => {
		const mine = !!viewer && String(r.creatorId) === viewer.userId;
		const favouritedAt = favAt.get(String(r._id)) ?? null;
		return {
			createdAt: r.createdAt,
			creator: authors.get(r.steamId) as ChatAuthor,
			deletableUntil: mine
				? new Date(r.createdAt.getTime() + EMOTE_DELETE_WINDOW_MS)
				: null,
			description: r.description ?? "",
			favouritedAt,
			favourites: r.favourites,
			id: String(r._id),
			image: r.image,
			isFavourite: favouritedAt !== null,
			mine,
			name: r.name,
		};
	});
}

/** Every emote people can use. */
export const listEmotes = (
	viewer: ChatActor | null
): Promise<EmoteListItem[]> => emoteItems(EMOTE_APPROVED, viewer);

/**
 * Emotes waiting for approval, oldest first (nobody can favourite one yet):
 * all of them for staff, else the viewer's own.
 */
export async function listWaitingEmotes(
	viewer: ChatActor | null
): Promise<EmoteListItem[]> {
	if (!viewer) {
		return [];
	}
	return await emoteItems(
		hasRole(viewer.role, "mod")
			? EMOTE_WAITING
			: { ...EMOTE_WAITING, creatorId: toObjectId(viewer.userId) },
		viewer
	);
}

/**
 * Lowercased emote name → image URL for every `:name:` token in `texts`
 * (legacy replaced each token whose name exists; MySQL names are case-insensitive).
 */
export async function resolveEmotes(
	texts: Iterable<string>
): Promise<Record<string, string>> {
	const names = new Set<string>();
	for (const text of texts) {
		for (const name of extractEmoteNames(text)) {
			names.add(name);
		}
	}
	return await resolveEmoteNames([...names]);
}

/** Lowercased name → image URL for the given emote names. */
export async function resolveEmoteNames(
	names: string[]
): Promise<Record<string, string>> {
	if (names.length === 0) {
		return {};
	}
	const emotes = await EmoteModel.find({
		...EMOTE_APPROVED,
		name: { $in: names },
	})
		.collation(EMOTE_NAME_COLLATION)
		.select("name image")
		.lean<{ image: string; name: string }[]>();
	return Object.fromEntries(emotes.map((e) => [e.name.toLowerCase(), e.image]));
}

export interface CreateEmoteInput {
	description: string;
	image: string;
	name: string;
}

/**
 * Create an emote. Enforces the legacy limit (5, or 100 for staff / Titan+)
 * race-free: the per-user lock document is bumped inside the transaction so
 * concurrent creates conflict and retry against the committed count. Staff
 * emotes work at once, all others wait for approval (and count to the limit).
 */
export async function createEmote(
	actor: ChatActor,
	input: CreateEmoteInput
): Promise<CreatedEmote> {
	const name = input.name.replaceAll(":", "").trim();
	if (!EMOTE_NAME_RE.test(name)) {
		throw new ChatError(
			400,
			"INVALID_NAME",
			"Emote names may only contain letters and numbers."
		);
	}
	const userId = toObjectId(actor.userId);
	const limit = emoteLimitFor(actor);
	const waiting = !hasRole(actor.role, "mod");
	// Ensure the lock document exists outside the transaction (an upsert race
	// inside a transaction would surface as a non-retryable duplicate key).
	try {
		await ChatQuotaLockModel.updateOne(
			{ key: EMOTE_LOCK_KEY, userId },
			{ $setOnInsert: { version: 0 } },
			{ upsert: true }
		);
	} catch (error) {
		if (!isDuplicateKeyError(error)) {
			throw error;
		}
	}
	try {
		// Many parallel creates by one user contend on the lock: allow extra retries.
		return await withTransaction(
			async (session) => {
				await ChatQuotaLockModel.updateOne(
					{ key: EMOTE_LOCK_KEY, userId },
					{ $inc: { version: 1 } },
					{ session }
				);
				const used = await EmoteModel.countDocuments({
					creatorId: userId,
				}).session(session);
				if (used >= limit) {
					throw new ChatError(
						409,
						"EMOTE_LIMIT",
						`You can only have ${limit} emotes.`
					);
				}
				const exists = await EmoteModel.exists({ name })
					.collation(EMOTE_NAME_COLLATION)
					.session(session);
				if (exists) {
					throw new ChatError(
						409,
						"EMOTE_EXISTS",
						"An emote with that name already exists."
					);
				}
				const [emote] = await EmoteModel.create(
					[
						{
							creatorId: userId,
							description: input.description,
							image: input.image,
							name,
							status: waiting ? "pending" : "approved",
							steamId: actor.steamId,
						},
					],
					{ session }
				);
				if (!emote) {
					throw new Error("Emote insert failed");
				}
				return { id: String(emote._id), name, waiting };
			},
			{ maxRetries: 20 }
		);
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			throw conflictFrom(
				error,
				"EMOTE_EXISTS",
				"An emote with that name already exists."
			);
		}
		throw error;
	}
}

interface DeletedEmote {
	createdAt: Date;
	creatorId?: ObjectId;
	image: string;
	name: string;
	status?: string;
	steamId: string;
}

/** The staff log row of an emote staff deleted; none for their own. */
async function logStaffDelete(
	actor: ChatActor,
	emote: DeletedEmote,
	session: mongoose.ClientSession
): Promise<void> {
	// An imported emote has no creator when its SteamID has no account here.
	const own = emote.creatorId
		? String(emote.creatorId) === actor.userId
		: emote.steamId === actor.steamId;
	if (own) {
		return;
	}
	await logStaffAction(
		{ id: actor.userId, name: actor.name || "Staff", steamId: actor.steamId },
		`deleted the emote :${emote.name}: (${emote.image}) of ${emote.steamId}`,
		{ session }
	);
}

/**
 * Delete an emote. Creators may delete within 1 hour of creation (legacy
 * delete_emote.php) or while it waits for approval; moderators may always
 * delete, and someone else's leaves a row in the staff log. Favourites are
 * removed too.
 */
export async function deleteEmote(
	actor: ChatActor,
	emoteId: string,
	options: { moderator?: boolean; now?: Date } = {}
): Promise<void> {
	const id = toObjectId(emoteId);
	const now = options.now ?? new Date();
	await withTransaction(async (session) => {
		const emote = await EmoteModel.findById(id)
			.select("creatorId createdAt image name status steamId")
			.session(session)
			.lean<DeletedEmote>();
		if (!emote) {
			throw new ChatError(404, "NOT_FOUND", "Emote not found.");
		}
		const waiting = emote.status === "pending";
		if (!options.moderator) {
			if (String(emote.creatorId) !== actor.userId) {
				throw new ChatError(
					403,
					"FORBIDDEN",
					"You do not have permission to delete this emote."
				);
			}
			if (
				!waiting &&
				now.getTime() - emote.createdAt.getTime() > EMOTE_DELETE_WINDOW_MS
			) {
				throw new ChatError(
					403,
					"DELETE_WINDOW_EXPIRED",
					"Emotes can no longer be deleted 1 hour after creation."
				);
			}
		}
		const filter =
			options.moderator || waiting
				? { _id: id }
				: {
						_id: id,
						createdAt: {
							$gte: new Date(now.getTime() - EMOTE_DELETE_WINDOW_MS),
						},
						creatorId: toObjectId(actor.userId),
					};
		const { deletedCount } = await EmoteModel.deleteOne(filter, { session });
		if (deletedCount !== 1) {
			throw new ChatError(404, "NOT_FOUND", "Emote not found.");
		}
		await EmoteFavouriteModel.deleteMany({ emoteId: id }, { session });
		await logStaffDelete(actor, emote, session);
	});
	invalidateEmoteCache();
}

/** Add an emote to the actor's favourites (legacy favourite_emote.php). */
export async function favouriteEmote(
	actor: ChatActor,
	emoteId: string
): Promise<FavouriteResponse<Date>> {
	const id = toObjectId(emoteId);
	if (!(await EmoteModel.exists({ ...EMOTE_APPROVED, _id: id }))) {
		throw new ChatError(404, "NOT_FOUND", "Emote not found.");
	}
	try {
		const fav = await EmoteFavouriteModel.create({
			emoteId: id,
			steamId: actor.steamId,
			userId: toObjectId(actor.userId),
		});
		return { favouritedAt: fav.createdAt };
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			throw conflictFrom(
				error,
				"ALREADY_FAVOURITED",
				"Emote is already in your favourites."
			);
		}
		throw error;
	}
}

/** Remove an emote from the actor's favourites (only the actor's own row). */
export async function unfavouriteEmote(
	actor: ChatActor,
	emoteId: string
): Promise<void> {
	const { deletedCount } = await EmoteFavouriteModel.deleteOne({
		emoteId: toObjectId(emoteId),
		userId: toObjectId(actor.userId),
	});
	if (deletedCount !== 1) {
		throw new ChatError(404, "NOT_FOUND", "Favourite not found.");
	}
}
