// The art jigsaws of a player (#301): which pieces they hold, and finishing an
// artwork. A finish takes one copy of each piece and gives the framed artwork
// in one transaction. The page sends how many times it says the artwork was
// finished, so a press that comes twice makes one and takes nothing more.
import {
	ART_FINISH_XP,
	ART_PIECE_NUMBERS,
	ARTWORKS,
	type ArtFinishResult,
	type ArtProgress,
	type ArtState,
	type Artwork,
	artworkById,
	pieceLegacyId,
} from "@hype/contracts/art-pieces";
import {
	ArtFinishModel,
	InventoryItemModel,
	type mongoose,
	StoreItemModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { grantProfileXp } from "../core/grant-xp";
import { recordXpDay } from "../core/xp-day";
import { madeFrom } from "../market/item-hold";
import { addSeasonXp } from "../progression/seasons/xp";
import { tradedCopies } from "./auto-slot-rules";
import { InventoryError } from "./errors";
import { endCopies } from "./item-gateway";
import { grantItems, type Id, type Owner } from "./items";
import { oid } from "./owned-counts";
import { NOT_WRAPPED } from "./wrapped";

type Session = mongoose.ClientSession | null;

/** One copy of a piece; `free` when the finish button may use it. */
interface PieceCopy {
	free: boolean;
	heldUntil?: Date | null;
	id: string;
	noResale?: boolean | null;
}

/** The player's copies by the `legacyId` of their piece, oldest first. */
async function pieceCopies(
	userId: Id,
	artworks: readonly Artwork[],
	session: Session = null
): Promise<Map<number, PieceCopy[]>> {
	const legacyIds = artworks.flatMap((artwork) =>
		ART_PIECE_NUMBERS.map((number) => pieceLegacyId(artwork, number))
	);
	const defs = await StoreItemModel.find(
		{ legacyId: { $in: legacyIds } },
		{ legacyId: 1 }
	)
		.session(session)
		.lean();
	const pieceOf = new Map(
		defs.map((def) => [String(def._id), def.legacyId ?? 0])
	);
	const rows = await InventoryItemModel.find(
		{ itemId: { $in: defs.map(({ _id }) => _id) }, userId, ...NOT_WRAPPED },
		{ favourite: 1, heldUntil: 1, itemId: 1, noResale: 1 }
	)
		.sort({ _id: 1 })
		.session(session)
		.lean();
	const traded =
		rows.length > 0 ? await tradedCopies(userId, session) : new Set<string>();
	const copies = new Map<number, PieceCopy[]>();
	for (const row of rows) {
		const legacyId = pieceOf.get(String(row.itemId)) ?? 0;
		const id = String(row._id);
		copies.set(legacyId, [
			...(copies.get(legacyId) ?? []),
			{
				free: !(row.favourite || traded.has(id)),
				heldUntil: row.heldUntil,
				id,
				noResale: row.noResale,
			},
		]);
	}
	return copies;
}

function progressOf(
	artwork: Artwork,
	copies: ReadonlyMap<number, readonly PieceCopy[]>,
	finished: number
): ArtProgress {
	return {
		finished,
		id: artwork.id,
		pieces: ART_PIECE_NUMBERS.map((number) => {
			const held = copies.get(pieceLegacyId(artwork, number)) ?? [];
			return {
				copies: held.length,
				free: held.filter(({ free }) => free).length,
				number,
			};
		}),
	};
}

/** Every artwork, with the player's pieces and how often they finished it. */
export async function artState(userId: Id): Promise<ArtState> {
	const [copies, finishes] = await Promise.all([
		pieceCopies(userId, ARTWORKS),
		ArtFinishModel.find({ userId }, { artwork: 1, times: 1 }).lean(),
	]);
	const times = new Map(finishes.map((row) => [row.artwork, row.times]));
	return {
		artworks: ARTWORKS.map((artwork) =>
			progressOf(artwork, copies, times.get(artwork.id) ?? 0)
		),
	};
}

const notReady = () =>
	new InventoryError(
		409,
		"ART_PIECES_MISSING",
		"You need one free copy of every piece. Favourites and pieces in a trade are not used. Nothing was taken."
	);

/** The XP of the first time, like any XP of the site: career, day and season. */
async function payFirst(
	owner: Owner,
	artwork: Artwork,
	finishId: mongoose.Types.ObjectId,
	session: mongoose.ClientSession
): Promise<number> {
	const added = await grantProfileXp(
		oid(owner.userId),
		ART_FINISH_XP,
		{
			meta: { artwork: artwork.id },
			reason: "inventory.art",
			ref: { id: String(finishId), type: "ArtFinish" },
		},
		session
	);
	const xp = added ?? ART_FINISH_XP;
	await recordXpDay(owner.steamId, xp, "other", session);
	await addSeasonXp({
		now: new Date(),
		session,
		steamId: owner.steamId,
		userId: owner.userId,
		xp: ART_FINISH_XP,
	});
	return xp;
}

async function finishIn(
	session: mongoose.ClientSession,
	owner: Owner,
	artwork: Artwork,
	before: number
): Promise<ArtFinishResult> {
	const mine = { artwork: artwork.id, userId: owner.userId };
	const state = async (times: number) =>
		progressOf(
			artwork,
			await pieceCopies(owner.userId, [artwork], session),
			times
		);
	// The write of the row comes first: of two presses at once, one waits here
	// and then reads the count of the other.
	const row = await ArtFinishModel.findOneAndUpdate(
		mine,
		{ $inc: { times: 1 } },
		{ returnDocument: "after", session, upsert: true }
	).lean();
	if (!row) {
		throw new Error("art: the finish was not saved");
	}
	if (row.times <= before) {
		// The page is ahead of the record, which never goes down.
		throw notReady();
	}
	const finished = await StoreItemModel.findOne(
		{ legacyId: artwork.legacyId },
		{ _id: 1 },
		{ session }
	).lean();
	if (!finished) {
		throw new Error(`art: ${artwork.id} is not in the catalog`);
	}
	const itemId = String(finished._id);
	if (row.times > before + 1) {
		await ArtFinishModel.updateOne(
			{ _id: row._id },
			{ $inc: { times: -1 } },
			{ session }
		);
		// What the earlier press made, for the page that never got its answer.
		const made = row.lastCopyId
			? await InventoryItemModel.exists({
					_id: row.lastCopyId,
					itemId: finished._id,
					userId: owner.userId,
				}).session(session)
			: null;
		return {
			...(await state(row.times - 1)),
			item: { copyId: made ? String(made._id) : null, itemId },
			repeated: true,
			xp: 0,
		};
	}
	const copies = await pieceCopies(owner.userId, [artwork], session);
	const used = ART_PIECE_NUMBERS.flatMap((number) => {
		const free = copies
			.get(pieceLegacyId(artwork, number))
			?.filter((copy) => copy.free);
		// One without a hold first, so the artwork gets none if it can be helped.
		const best = free?.find(({ heldUntil }) => !heldUntil) ?? free?.[0];
		return best ? [best] : [];
	});
	if (used.length !== ART_PIECE_NUMBERS.length) {
		throw notReady();
	}
	const ref = { id: row._id, type: "ArtFinish" };
	const ended = await endCopies(
		owner.userId,
		used.map(({ id }) => id),
		{ event: "used", ref, via: "craft" },
		session,
		{ favourite: { $ne: true }, ...NOT_WRAPPED }
	);
	if (ended.length !== used.length) {
		throw notReady();
	}
	const [copyId] = await grantItems(owner, finished._id, 1, session, {
		cause: { activity: "art", origin: "craft", ref },
		...madeFrom(used),
	});
	if (!copyId) {
		throw new Error(`art: ${artwork.id} was not given`);
	}
	await ArtFinishModel.updateOne(
		{ _id: row._id },
		{ $set: { lastCopyId: copyId } },
		{ session }
	);
	const xp =
		row.times === 1 ? await payFirst(owner, artwork, row._id, session) : 0;
	return {
		...(await state(row.times)),
		item: { copyId: String(copyId), itemId },
		repeated: false,
		xp,
	};
}

/**
 * Finish an artwork: one free copy of each piece becomes the framed artwork.
 * `before` is how many times the player's page says they finished it; when the
 * record is past that, an earlier press did it and nothing is taken.
 */
export async function finishArtwork(
	owner: Owner,
	artworkId: string,
	before: number
): Promise<ArtFinishResult> {
	const artwork = artworkById(artworkId);
	if (!artwork) {
		throw new InventoryError(
			404,
			"ARTWORK_NOT_FOUND",
			"This artwork does not exist."
		);
	}
	return await withTransaction((session) =>
		finishIn(session, owner, artwork, before)
	);
}
