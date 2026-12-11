// Custom emotes: catalogue, creation (with per-user limit), deletion, favourites.
import type {
	CreatedEmote,
	EmoteItem,
	EmoteQuota,
	FavouriteResponse,
} from "@hype/contracts/chat";
import {
	ChatQuotaLockModel,
	EMOTE_NAME_COLLATION,
	EmoteFavouriteModel,
	EmoteModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import type { ChatAuthor } from "./authors";
import { loadAuthors } from "./authors";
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

interface EmoteAggRow {
	_id: ObjectId;
	createdAt: Date;
	creatorId?: ObjectId;
	description?: string;
	favourites: number;
	image: string;
	name: string;
	steamId: string;
}

/**
 * Every emote, most favourited first (legacy ORDER BY favourites DESC), with
 * the viewer's favourite state.
 */
export async function listEmotes(
	viewer: ChatActor | null
): Promise<EmoteListItem[]> {
	const rows = await EmoteModel.aggregate<EmoteAggRow>([
		{
			$lookup: {
				as: "favs",
				foreignField: "emoteId",
				from: EmoteFavouriteModel.collection.name,
				localField: "_id",
				pipeline: [{ $count: "n" }],
			},
		},
		{
			$addFields: {
				favourites: { $ifNull: [{ $first: "$favs.n" }, 0] },
			},
		},
		{ $project: { favs: 0 } },
		// Key order matters: favourites first, then oldest first.
		{ $sort: { favourites: -1, createdAt: 1, _id: 1 } },
	]);
	const mineFavs = viewer
		? await EmoteFavouriteModel.find({ userId: toObjectId(viewer.userId) })
				.select("emoteId createdAt")
				.lean<{ createdAt: Date; emoteId: ObjectId }[]>()
		: [];
	const favAt = new Map(mineFavs.map((f) => [String(f.emoteId), f.createdAt]));
	const authors = await loadAuthors(rows.map((r) => r.steamId));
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
	const emotes = await EmoteModel.find({ name: { $in: names } })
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
 * concurrent creates conflict and retry against the committed count.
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
							steamId: actor.steamId,
						},
					],
					{ session }
				);
				if (!emote) {
					throw new Error("Emote insert failed");
				}
				return { id: String(emote._id), name };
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

/**
 * Delete an emote. Creators may delete within 1 hour of creation (legacy
 * delete_emote.php); moderators may always delete. Favourites are removed too.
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
			.select("creatorId createdAt")
			.session(session)
			.lean<{ createdAt: Date; creatorId?: ObjectId }>();
		if (!emote) {
			throw new ChatError(404, "NOT_FOUND", "Emote not found.");
		}
		if (!options.moderator) {
			if (String(emote.creatorId) !== actor.userId) {
				throw new ChatError(
					403,
					"FORBIDDEN",
					"You do not have permission to delete this emote."
				);
			}
			if (now.getTime() - emote.createdAt.getTime() > EMOTE_DELETE_WINDOW_MS) {
				throw new ChatError(
					403,
					"DELETE_WINDOW_EXPIRED",
					"Emotes can no longer be deleted 1 hour after creation."
				);
			}
		}
		const filter = options.moderator
			? { _id: id }
			: {
					_id: id,
					createdAt: { $gte: new Date(now.getTime() - EMOTE_DELETE_WINDOW_MS) },
					creatorId: toObjectId(actor.userId),
				};
		const { deletedCount } = await EmoteModel.deleteOne(filter, { session });
		if (deletedCount !== 1) {
			throw new ChatError(404, "NOT_FOUND", "Emote not found.");
		}
		await EmoteFavouriteModel.deleteMany({ emoteId: id }, { session });
	});
}

/** Add an emote to the actor's favourites (legacy favourite_emote.php). */
export async function favouriteEmote(
	actor: ChatActor,
	emoteId: string
): Promise<FavouriteResponse<Date>> {
	const id = toObjectId(emoteId);
	if (!(await EmoteModel.exists({ _id: id }))) {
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
