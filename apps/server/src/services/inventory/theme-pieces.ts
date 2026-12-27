// The pieces of a theme became items of their own (#1850). Before that, a theme
// item was the whole set, so nobody may lose by it: every theme copy from
// before gives whoever holds it the five pieces, once.
//
// How it stays exact:
// - One step, once (a marker in `data_migrations`), gives the theme items
//   their new single price and writes down the serial of every copy there is:
//   in an inventory, on the Marketplace, held by a game or in a gift parcel
//   (Secret Santa, birthday gifts). The first version left the parcels out, so
//   they have a flag of their own on the marker and are added once.
// - Each written down copy is given its pieces in a transaction of its own that
//   claims its row first, so a second run or a second replica gives nothing.
// - A copy that is listed, offered in a trade, wrapped, in a parcel or held
//   waits. Whoever gets it then gets the pieces too: a buyer never gets less
//   than they saw.
// - What was paid for the copy is shared over the six items, so the shop buys
//   the set back for what it bought the theme back for, and no more.
import {
	FLAIR_KIND_LABEL,
	findFlairItem,
	flairShopCents,
	THEME_FLAIR,
	THEME_PIECE_KINDS,
	themeBundleCents,
	themePieceId,
	themeSetIds,
} from "@hype/contracts/flair-catalog";
import { siteItemLegacyId } from "@hype/contracts/site-items";
import {
	BankItemModel,
	BirthdayGiftModel,
	InventoryItemModel,
	MarketListingModel,
	mongoose,
	ProfileModel,
	SecretSantaParcelModel,
	StoreItemModel,
	ThemePieceGrantModel,
	TradeItemModel,
	TradeOfferModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

import { shareOut } from "../commerce/bundle-price";
import { notify } from "../core/notifications";
import { ownedSoldFlair } from "../flair/ownership";
import { setPaidPrice } from "./item-gateway-wrap";
import { type ClientSession, grantItems, type Owner } from "./items";
import { ensureSiteItems, siteStoreItems } from "./site-items";
import { NOT_WRAPPED } from "./wrapped";

type ObjectId = mongoose.Types.ObjectId;

export const THEME_PIECES_ID = "theme-pieces";

/** A server of the version before may still sell a whole theme this long. */
const OLD_SERVERS_MS = 60 * 60_000;

/** Their owners know the theme: no news for the drops feed. */
const CAUSE = { feed: false, origin: "shop" } as const;

const BADLANDS = "theme-badlands";
/** It named a frame that is an item of its own now. */
const OLD_BADLANDS_BLURB =
	"The bomb rolls through the canyon to its last stop. Red rock, a timber trestle and a frame of railway track.";

interface Marker {
	_id: string;
	at: Date;
	/** Theme copies there were. */
	copies: number;
	/** When the copies in gift parcels were written down. */
	parcels?: Date;
	/** Players who had one in their inventory. */
	players: number;
}

const markers = () => mongoose.connection.collection<Marker>("data_migrations");

const SET_IDS = THEME_FLAIR.flatMap(({ id }) => themeSetIds(id));

/** What a theme cost while it was the whole set, and what the theme costs now. */
const pricesOf = (themeId: string) => {
	const quality = findFlairItem(themeId)?.quality ?? "Legendary";
	return { alone: flairShopCents(quality), whole: themeBundleCents(quality) };
};

/** Theme id by store item id. */
async function themeItems(
	session?: ClientSession
): Promise<Map<string, string>> {
	const items = await siteStoreItems(
		"flair",
		THEME_FLAIR.map(({ id }) => id),
		session
	);
	return new Map([...items].map(([theme, _id]) => [String(_id), theme]));
}

/* -------------------------------- the step -------------------------------- */

/** The theme items cost what one item costs, unless staff set another price. */
async function repriceThemes(
	themes: Map<string, string>,
	session: ClientSession
): Promise<void> {
	for (const [_id, theme] of themes) {
		const { alone, whole } = pricesOf(theme);
		// biome-ignore lint/performance/noAwaitInLoops: one transaction, one write at a time
		await StoreItemModel.updateOne(
			{ _id, price: whole },
			{ $set: { price: alone } },
			{ session }
		);
	}
	const text = (blurb = "") => `${FLAIR_KIND_LABEL.theme}. ${blurb}`;
	await StoreItemModel.updateOne(
		{
			description: text(OLD_BADLANDS_BLURB),
			legacyId: siteItemLegacyId({ id: BADLANDS, source: "flair" }),
		},
		{ $set: { description: text(findFlairItem(BADLANDS)?.blurb) } },
		{ session }
	);
}

interface CopyRow {
	itemId: ObjectId;
	serial?: number | null;
	userId?: ObjectId;
}

interface ParcelCopy extends CopyRow {
	/** `_id` of the inventory row, before and after the parcel. */
	inventoryItemId: ObjectId;
}

/** Every theme copy there is outside a gift parcel (see addParcelCopies). */
async function themeCopies(
	themes: Map<string, string>,
	session: ClientSession
): Promise<CopyRow[]> {
	const itemId = { $in: [...themes.keys()] };
	const fields = { itemId: 1, serial: 1, userId: 1 };
	const owned = await InventoryItemModel.find(
		{ itemId, quantity: { $gt: 0 } },
		fields,
		{ session }
	).lean<CopyRow[]>();
	const held = await BankItemModel.find({ deleted: false, itemId }, fields, {
		session,
	}).lean<CopyRow[]>();
	const listed = await MarketListingModel.find(
		{ itemId, status: "active" },
		{ itemId: 1, "snapshot.serial": 1 },
		{ session }
	).lean<{ itemId: ObjectId; snapshot?: { serial?: number } }[]>();
	return [
		...owned,
		...held.map(({ itemId: id, serial }) => ({ itemId: id, serial })),
		...listed.map((row) => ({
			itemId: row.itemId,
			serial: row.snapshot?.serial,
		})),
	];
}

/** Writes copies down; one that is already there is left as it is. */
async function writeDown(
	copies: readonly CopyRow[],
	themes: Map<string, string>,
	session?: ClientSession
): Promise<number> {
	const rows = copies.flatMap(({ itemId, serial }) => {
		const theme = themes.get(String(itemId));
		return theme && serial ? [{ serial, theme }] : [];
	});
	if (rows.length === 0) {
		return 0;
	}
	const { upsertedCount } = await ThemePieceGrantModel.bulkWrite(
		rows.map(({ serial, theme }) => ({
			updateOne: {
				filter: { serial },
				update: { $setOnInsert: { givenAt: null, serial, theme } },
				upsert: true,
			},
		})),
		{ session }
	);
	return upsertedCount;
}

/**
 * Writes down the theme copies that lay in a gift parcel when the step ran,
 * once. A parcel keeps its list after it was opened or returned, so a gift that
 * came out before this ran counts too. The row id of a copy says when it was
 * made: one made after the step was bought alone.
 */
async function addParcelCopies(
	marker: Marker,
	now: Date,
	session: ClientSession
): Promise<void> {
	if (marker.parcels) {
		return;
	}
	const { modifiedCount } = await markers().updateOne(
		{ _id: THEME_PIECES_ID, parcels: { $exists: false } },
		{ $set: { parcels: now } },
		{ session }
	);
	if (modifiedCount === 0) {
		return;
	}
	const themes = await themeItems(session);
	const filter = { "items.itemId": { $in: [...themes.keys()] } };
	const santa = await SecretSantaParcelModel.find(
		filter,
		{ items: 1 },
		{ session }
	).lean<{ items: ParcelCopy[] }[]>();
	const birthday = await BirthdayGiftModel.find(
		filter,
		{ items: 1 },
		{ session }
	).lean<{ items: ParcelCopy[] }[]>();
	await writeDown(
		[...santa, ...birthday]
			.flatMap(({ items }) => items)
			.filter(
				({ inventoryItemId }) => inventoryItemId.getTimestamp() <= marker.at
			),
		themes,
		session
	);
}

/** Runs the step when it never ran; the marker either way. */
async function step(now: Date, session: ClientSession): Promise<Marker> {
	const ran = await markers().findOne({ _id: THEME_PIECES_ID }, { session });
	if (ran) {
		return ran;
	}
	const themes = await themeItems(session);
	await repriceThemes(themes, session);
	const copies = await themeCopies(themes, session);
	const marker = {
		_id: THEME_PIECES_ID,
		at: now,
		copies: await writeDown(copies, themes, session),
		players: new Set(
			copies.flatMap(({ userId }) => (userId ? [String(userId)] : []))
		).size,
	};
	await markers().insertOne(marker, { session });
	return marker;
}

/**
 * Themes a server of the version before sold after the step: what was paid says
 * so, since a theme alone costs less now.
 */
async function addLateCopies(): Promise<number> {
	const themes = await themeItems();
	if (themes.size === 0) {
		return 0;
	}
	const late = await InventoryItemModel.find(
		{
			$or: [...themes].map(([itemId, theme]) => ({
				itemId,
				paidPrice: { $gt: pricesOf(theme).alone },
			})),
		},
		{ itemId: 1, serial: 1 }
	).lean<CopyRow[]>();
	return await writeDown(late, themes);
}

/* ------------------------------- the pieces ------------------------------- */

interface HeldCopy {
	_id: ObjectId;
	heldUntil?: Date | null;
	paidPrice?: number | null;
	steamId?: string | null;
	userId: ObjectId;
}

const isOffered = async (
	{ _id }: HeldCopy,
	session: ClientSession
): Promise<boolean> => {
	const tradeIds = await TradeItemModel.find(
		{ inventoryItemId: _id },
		{ tradeId: 1 },
		{ session }
	).lean<{ tradeId: ObjectId }[]>();
	return (
		tradeIds.length > 0 &&
		(await TradeOfferModel.exists({
			_id: { $in: tradeIds.map(({ tradeId }) => tradeId) },
			status: "pending",
		}).session(session)) !== null
	);
};

/**
 * A player who wears the theme keeps the look they have: the pieces go on where
 * the theme's own showed. The kinds they had swapped stay swapped.
 */
async function wearPieces(
	steamId: string,
	theme: string,
	session: ClientSession
): Promise<void> {
	const worn = { "flair.theme": theme, steamId };
	const profile = await ProfileModel.findOne(
		worn,
		{ "flair.themeOver": 1 },
		{ session }
	).lean<{ flair?: { themeOver?: string[] } }>();
	if (!profile) {
		return;
	}
	const swapped = profile.flair?.themeOver ?? [];
	const pieces = THEME_PIECE_KINDS.filter((kind) => !swapped.includes(kind));
	await ProfileModel.updateOne(
		worn,
		{
			$pull: { "flair.themeOver": { $in: [...THEME_PIECE_KINDS] } },
			...(pieces.length > 0
				? {
						$set: Object.fromEntries(
							pieces.map((kind) => [`flair.${kind}`, themePieceId(theme, kind)])
						),
					}
				: {}),
		},
		{ session }
	);
}

/** The five pieces for one copy; false while it waits or was given. */
async function giveOne(
	{ serial, theme }: { serial: number; theme: string },
	items: Map<string, ObjectId>,
	now: Date,
	session: ClientSession
): Promise<boolean> {
	const copy = await InventoryItemModel.findOne(
		{ quantity: { $gt: 0 }, serial, ...NOT_WRAPPED },
		null,
		{ session }
	).lean<HeldCopy>();
	const pieceIds = themeSetIds(theme).slice(1);
	const pieces = pieceIds.flatMap((id) => {
		const itemId = items.get(id);
		return itemId ? [{ id, itemId }] : [];
	});
	if (
		!copy ||
		pieces.length < pieceIds.length ||
		(await isOffered(copy, session))
	) {
		return false;
	}
	const claimed = await ThemePieceGrantModel.updateOne(
		{ givenAt: null, serial },
		{ $set: { givenAt: now } },
		{ session }
	);
	if (claimed.modifiedCount === 0) {
		return false;
	}
	const profile = await ProfileModel.findOne(
		{ userId: copy.userId },
		{ steamId: 1 },
		{ session }
	).lean<{ steamId: string }>();
	const steamId = profile?.steamId ?? copy.steamId ?? "";
	const owner: Owner = { steamId, userId: copy.userId };
	const had = await ownedSoldFlair(owner, pieceIds, session);
	// Six items of one rarity cost the same, so each has the same share.
	const [own = 0, ...shares] = shareOut(
		copy.paidPrice ?? pricesOf(theme).whole,
		[1, ...pieces.map(() => 1)]
	);
	await setPaidPrice(copy._id, own, session);
	for (const [index, { itemId }] of pieces.entries()) {
		// biome-ignore lint/performance/noAwaitInLoops: one transaction, one write at a time
		await grantItems(owner, itemId, 1, session, {
			cause: CAUSE,
			heldUntil: copy.heldUntil ?? undefined,
			paidPrice: shares[index] ?? 0,
		});
	}
	if (had.size > 0) {
		// A second copy of a theme: they know, and wear what they chose.
		return true;
	}
	await wearPieces(steamId, theme, session);
	const name = findFlairItem(theme)?.name ?? "";
	await notify(
		{
			category: "activity",
			href: "/loadout/website#look",
			message: `The frame, avatar backdrop, nameplate, banner and name style of your ${name} theme are items of their own now. All five are in your inventory: wear, trade or sell each one.`,
			push: false,
			recipientId: copy.userId,
			title: `Your ${name} theme became a set`,
			type: "flair.theme-pieces",
		},
		session
	);
	return true;
}

export interface ThemePiecesReport {
	/** Theme copies whose holder got the pieces in this run. */
	given: number;
	/** Theme copies that wait: listed, offered, wrapped, in a parcel or held. */
	waiting: number;
}

/** Every step above; safe to run again, on any number of replicas. */
export async function giveThemePieces(
	now = new Date()
): Promise<ThemePiecesReport> {
	let items = await siteStoreItems("flair", SET_IDS);
	if (items.size < SET_IDS.length) {
		await ensureSiteItems(now);
		items = await siteStoreItems("flair", SET_IDS);
	}
	let marker: Marker | null;
	try {
		marker = await withTransaction(async (session) => {
			const done = await step(now, session);
			await addParcelCopies(done, now, session);
			return done;
		});
	} catch (error) {
		// Another replica runs the step now: the next run goes on from there.
		if (isDuplicateKeyError(error)) {
			return { given: 0, waiting: 0 };
		}
		throw error;
	}
	if (now.getTime() - marker.at.getTime() < OLD_SERVERS_MS) {
		await addLateCopies();
	}
	const waiting = await ThemePieceGrantModel.find(
		{ givenAt: null },
		{ serial: 1, theme: 1 }
	).lean<{ serial: number; theme: string }[]>();
	let given = 0;
	for (const row of waiting) {
		// biome-ignore lint/performance/noAwaitInLoops: one copy, one transaction
		const done = await withTransaction((session) =>
			giveOne(row, items, now, session)
		);
		given += done ? 1 : 0;
	}
	return { given, waiting: waiting.length - given };
}
