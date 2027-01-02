// Write side of the drops feed. Called by the item gateway in the same
// transaction when copies are created by luck or play (drop, unbox, craft,
// reward) and when copies are given (a shop gift, a gift parcel, a giveaway
// prize or a staff grant: `gift`, #1061). It records and shows; nothing
// moves because of it.
import {
	DROP_HOW_BY_ORIGIN,
	isNotableDrop,
	qualityRankOf,
} from "@hype/contracts/item-history";
import { isShownItemType } from "@hype/contracts/shop-categories";
import { ItemDropModel, mongoose, StoreItemModel } from "@hype/db";
import type { KeptWeapon } from "@hype/game-contract";

import { logMemberDrops } from "../guilds/events";
import { shareFinds } from "../social/moment-finds";
import { causeSource } from "./item-earned";
import type { ItemCause } from "./item-history";
import type { StoredItemOrigin } from "./item-origin";

type ObjectId = mongoose.Types.ObjectId;
type ClientSession = mongoose.ClientSession;
type Id = string | ObjectId;

export interface DropInput {
	itemId: Id;
	quantity: number;
	/** Serials of the copies; the row links to one only when it is one copy. */
	serials: readonly number[];
	/** The copies are Shiny (#313). */
	shiny?: boolean;
	steamId: string;
	/** The Unusual effect the copies carry. */
	unusual?: number | undefined;
	userId: Id;
	/** The weapon as it was dropped, for one a player kept. */
	weapon?: KeptWeapon | undefined;
}

/**
 * What the feed says of one grant: a line for its plain copies and one for the
 * Shiny ones (#313), so a rare find is never lost in a stack.
 */
export function dropsOf(
	grant: {
		itemId: Id;
		owner: { steamId: string; userId: Id };
		unusual?: number;
		weapon?: KeptWeapon;
	},
	rows: readonly { serial?: number | null; shiny?: boolean | null }[]
): DropInput[] {
	return [false, true].flatMap((shiny) => {
		const mine = rows.filter((row) => Boolean(row.shiny) === shiny);
		return mine.length === 0
			? []
			: [
					{
						itemId: grant.itemId,
						quantity: mine.length,
						serials: mine.map((row) => row.serial as number),
						...(shiny ? { shiny } : {}),
						steamId: grant.owner.steamId,
						unusual: grant.unusual,
						userId: grant.owner.userId,
						weapon: grant.weapon,
					},
				];
	});
}

/** One given grant: the recipient, the copies and who gave them how. */
export interface GiftDropInput {
	itemId: Id;
	/** The copies' gift origin (#1053): the giver, the kind and the way. */
	origin: StoredItemOrigin;
	quantity: number;
	serials: readonly number[];
	steamId?: string | null;
	userId: Id;
}

const oid = (id: Id): ObjectId =>
	typeof id === "string" ? new mongoose.Types.ObjectId(id) : id;

interface DropDefs {
	/** Whether players see the item yet: pets wait for their release (#1608). */
	isShown: (drop: { itemId: Id }) => boolean;
	qualityOf: (itemId: Id) => string;
}

/** What the feed asks of the item definitions. */
async function loadDropDefs(
	itemIds: readonly Id[],
	session?: ClientSession
): Promise<DropDefs> {
	const ids = [...new Set(itemIds.map(String))];
	const defs = await StoreItemModel.find(
		{ _id: { $in: ids } },
		{ quality: 1, type: 1 },
		{ session }
	).lean<{ _id: ObjectId; quality?: string; type?: string }[]>();
	const byId = new Map(defs.map((d) => [String(d._id), d]));
	return {
		isShown: ({ itemId }) =>
			isShownItemType(byId.get(String(itemId))?.type ?? ""),
		qualityOf: (itemId) => byId.get(String(itemId))?.quality ?? "Common",
	};
}

/** The quality of each item definition ("Common" when unknown). */
export const qualitiesOf = async (
	itemIds: readonly Id[],
	session?: ClientSession
): Promise<(itemId: Id) => string> =>
	(await loadDropDefs(itemIds, session)).qualityOf;

/** The serial a feed row links to: only a row of exactly one copy has one. */
const serialOf = (drop: { quantity: number; serials: readonly number[] }) =>
	drop.quantity === 1 && drop.serials[0] ? { serial: drop.serials[0] } : {};

/** What a game server tells its own chat when a player gets it as a drop. */
const SAID_IN_GAME: ReadonlySet<string | undefined> = new Set([
	"basket-of-eggs",
	"loot",
	"stack-of-chests",
]);

/**
 * The game server that printed the find to everyone on it at that moment, so
 * the all-server line skips it: a drop (titan-supply/loot.sp), a chest or
 * fragment opened in game (titan-store/reveal.sp), an egg basket or a stack of
 * chests (titan-consumables/results.sp), what opened by itself
 * (titan-economy/levelchest.sp). Null when no server did.
 */
function toldOn(cause: ItemCause): ObjectId | null {
	const { activity, origin, saidOn, server } = cause;
	if (saidOn) {
		return oid(saidOn);
	}
	return server && (origin === "chest" || SAID_IN_GAME.has(activity))
		? oid(server.id)
		: null;
}

/**
 * One feed row per grant (player, item, quantity; `dropsOf`) when the cause is a drop,
 * an unbox, a craft or a reward. Purchases, trades, market sales and refunds
 * write nothing; gifts and staff grants are written by `recordGiftDrops`.
 * A pet writes nothing while players don't see pets yet (#1608).
 * A rare find also gets a line in the finder's guild log and a feed post,
 * unless everyone got one (`cause.news`).
 */
export async function recordDrops(
	made: readonly DropInput[],
	cause: ItemCause,
	session: ClientSession
): Promise<number> {
	const how = DROP_HOW_BY_ORIGIN[cause.origin];
	if (!how || cause.feed === false || made.length === 0) {
		return 0;
	}
	const { isShown, qualityOf } = await loadDropDefs(
		made.map((d) => d.itemId),
		session
	);
	const drops = made.filter(isShown);
	if (drops.length === 0) {
		return 0;
	}
	const quality = (drop: DropInput) => qualityOf(drop.itemId);
	const earned = causeSource(cause);
	await ItemDropModel.insertMany(
		drops.map((drop) => ({
			...(cause.activity ? { activity: cause.activity } : {}),
			...(earned ? { earned } : {}),
			how,
			itemId: oid(drop.itemId),
			// A Shiny copy is a find whatever its quality.
			notable: Boolean(drop.shiny) || isNotableDrop(how, quality(drop)),
			quality: quality(drop),
			qualityRank: qualityRankOf(quality(drop)),
			quantity: drop.quantity,
			...serialOf(drop),
			...(drop.shiny ? { shiny: true } : {}),
			...(cause.server
				? {
						serverId: oid(cause.server.id),
						serverMap: cause.server.map,
						serverName: cause.server.name,
					}
				: {}),
			...(cause.sourceItemId ? { sourceItemId: oid(cause.sourceItemId) } : {}),
			steamId: drop.steamId,
			userId: oid(drop.userId),
		})),
		{ session }
	);
	if (cause.news === false) {
		return drops.length;
	}
	const finds = drops.map((drop) => ({ ...drop, quality: quality(drop) }));
	await logMemberDrops(how, finds, session);
	await shareFinds(how, finds, { saidOn: toldOn(cause), session });
	return drops.length;
}

/**
 * One `gift` feed row per given grant: a shop gift, a Secret Santa or
 * birthday parcel, a giveaway prize or a staff grant (#1061). The row keeps
 * the copy's origin (who gave it and how) for the gift label and badge.
 * Every gift is notable, whatever its quality. Gifts get no guild log line.
 */
export async function recordGiftDrops(
	gifts: readonly GiftDropInput[],
	session: ClientSession
): Promise<number> {
	const some = gifts.filter((g) => g.quantity > 0);
	if (some.length === 0) {
		return 0;
	}
	const { isShown, qualityOf } = await loadDropDefs(
		some.map((g) => g.itemId),
		session
	);
	const given = some.filter(isShown);
	if (given.length === 0) {
		return 0;
	}
	await ItemDropModel.insertMany(
		given.map((g) => {
			const quality = qualityOf(g.itemId);
			return {
				gift: g.origin,
				how: "gift" as const,
				itemId: oid(g.itemId),
				notable: isNotableDrop("gift", quality),
				quality,
				qualityRank: qualityRankOf(quality),
				quantity: g.quantity,
				...serialOf(g),
				...(g.steamId ? { steamId: g.steamId } : {}),
				userId: oid(g.userId),
			};
		}),
		{ session }
	);
	return given.length;
}
