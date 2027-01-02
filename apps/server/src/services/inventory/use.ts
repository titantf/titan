// use_item.php: Shelf Expanders (once backpack expanders), refunds, the mystery bundle, gift cards,
// the Titan+ gift and EXP packs, plus the Golden Key (#1050), the Lunar New Year red packet (#187) and the
// Double XP cheat code (#264).
// Each handler consumes the row in the caller's transaction; the definition is unequipped when the last
// copy is used.
import { plainText } from "@hype/contracts/colour-codes";
import { expPackMessage } from "@hype/contracts/exp-pack";
import type { FoundSurface } from "@hype/contracts/found";
import type { UseResult } from "@hype/contracts/inventory";
import {
	formatCredits,
	RED_PACKET_FUNCTION,
} from "@hype/contracts/lunar-new-year";
import {
	SHELF_EXPANDER_FUNCTION,
	SHELF_RULES,
	shelvesFromSlots,
} from "@hype/contracts/market-limits";
import {
	mongoose,
	PLUS_LIFETIME,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { credit } from "@hype/db/lib/wallet";
import {
	cheatCodeOf,
	isCheatCodeFunction,
	isDoubleXpFunction,
} from "@hype/game-contract";

import { MILLI_XP, raiseCareerXp } from "../core/career-xp";
import { recordXpDay } from "../core/xp-day";
import { checkRolesOfUser } from "../discord-bot/role-nudge";
import {
	cheatCappedMessage,
	runPersonalCode,
} from "../game/store/cheat-personal";
import { madeFrom } from "../market/item-hold";
import { addSeasonXp } from "../progression/seasons/xp";
import { syncRoleTitlesSoon } from "../titles/role-sync-soon";
import { MYSTERY_BUNDLE, PLUS_GIFT_MS, REFUND_CREDITS } from "./catalog";
import { assertNotCollectable } from "./collectables";
import { InventoryError } from "./errors";
import { type FoundRef, itemRefs, recordUnboxed } from "./found";
import {
	armGoldenKey,
	GOLDEN_KEY_ARMED_MESSAGE,
	GOLDEN_KEY_FUNCTION,
	GOLDEN_KEY_READY_MESSAGE,
} from "./golden-key";
import type { CauseServer, ItemEnd } from "./item-history";
import {
	type ClientSession,
	consume,
	grantItems,
	type Id,
	loadOwned,
	type Owner,
	type StoreItemDoc,
} from "./items";
import { pruneLoadout } from "./loadout";
import { drawRedPacket } from "./red-packet";

const GIFT_RE = /^Item_Gift(\d+)$/u;
const EXP_RE = /Item_EXPPack(\d+)/u;

const notUsable = () =>
	new InventoryError(400, "NOT_USABLE", "This item cannot be used.");

/**
 * Where a use happened: the game passes its server (drops feed) and the
 * surface the player watched it on (items it hands out are written seen
 * there in the found-items inbox; default the website).
 */
export interface UseOrigin {
	/** Opened by the player's own setting (#2281): it never uses a waiting Golden Key. */
	auto?: boolean;
	/** The game server that prints what came out, for an opening by itself (#7055). */
	saidOn?: Id | null;
	server?: CauseServer | null;
	surface?: FoundSurface;
}

interface UseContext {
	inventoryId: Id;
	item: StoreItemDoc;
	origin: UseOrigin;
	owner: Owner;
	session: ClientSession;
}

/** A used item ends: written to the item history by `consume`. */
const APPLIED: ItemEnd = { event: "used", via: "applied" };

/**
 * Item_BackpackExpander, the Shelf Expander: Epic +1 / Legendary +2 market
 * shelves, kept as +100 / +200 `Profile.maxSlots` (see `shelvesFromSlots`).
 * Refused, and not consumed, when it would take the stall past the cap.
 */
async function applyShelfExpander({
	inventoryId,
	item,
	owner,
	session,
}: UseContext): Promise<UseResult> {
	const add = SHELF_RULES.perExpander[item.quality ?? ""];
	if (!add) {
		throw notUsable();
	}
	const { base, cap, slotsPerShelf } = SHELF_RULES;
	// shelvesFromSlots(maxSlots) + add <= cap, as one conditional write.
	const below = (cap - base - add + 1) * slotsPerShelf;
	const profile = await ProfileModel.findOneAndUpdate(
		{
			$or: [{ maxSlots: { $lt: below } }, { maxSlots: null }],
			userId: owner.userId,
		},
		{ $inc: { maxSlots: add * slotsPerShelf } },
		{ projection: { maxSlots: 1 }, returnDocument: "after", session }
	).lean();
	if (!profile) {
		throw new InventoryError(
			400,
			"SHELF_LIMIT",
			`Your market stall cannot go past ${cap} shelves. The Shelf Expander was not used and is still in your inventory.`
		);
	}
	await consume(owner, inventoryId, session, APPLIED);
	const total = shelvesFromSlots(profile.maxSlots);
	return {
		consumed: true,
		message: `Your market stall now has ${total} shelves.`,
	};
}

/** Item_Refund: +$15.00 */
async function applyRefund({
	inventoryId,
	owner,
	session,
}: UseContext): Promise<UseResult> {
	await consume(owner, inventoryId, session, APPLIED);
	await credit(owner.userId, "credits", REFUND_CREDITS, {
		reason: "inventory.use.refund",
		ref: { id: String(inventoryId), type: "InventoryItem" },
		session,
	});
	return {
		consumed: true,
		message: "$15.00 was credited to your account balance.",
	};
}

/** Item_Mystery: 5× item 2330 + 5× item 2331. */
async function applyMysteryBundle({
	inventoryId,
	item,
	origin,
	owner,
	session,
}: UseContext): Promise<UseResult> {
	const used = await consume(owner, inventoryId, session, APPLIED);
	const rewards = await StoreItemModel.find(
		{ legacyId: { $in: MYSTERY_BUNDLE.map(([id]) => id) } },
		{ _id: 1, legacyId: 1, name: 1 },
		{ session }
	).lean();
	const refs: FoundRef[] = [];
	const given: string[] = [];
	for (const [legacyId, qty] of MYSTERY_BUNDLE) {
		const reward = rewards.find((r) => r.legacyId === legacyId);
		if (!reward) {
			throw new InventoryError(
				400,
				"REWARD_MISSING",
				"This bundle's contents are unavailable."
			);
		}
		// biome-ignore lint/performance/noAwaitInLoops: sequential writes in one transaction session
		const ids = await grantItems(owner, reward._id, qty, session, {
			cause: {
				origin: "chest",
				ref: { id: inventoryId, type: "InventoryItem" },
				server: origin.server,
				sourceItemId: item._id,
			},
			...madeFrom([used]),
		});
		refs.push(...itemRefs(ids, reward._id));
		given.push(`${qty}× ${plainText(reward.name)}`);
	}
	await recordUnboxed(owner, refs, origin.surface ?? "web", session);
	return {
		consumed: true,
		message: `Merry Christmas! You got ${given.join(" and ")}.`,
	};
}

/**
 * Item_Gift…Plus: extend Titan Plus by 31 days (from now when expired).
 * Refused, and not consumed, with lifetime Titan+: there is nothing to add.
 */
async function applyPlusGift({
	inventoryId,
	owner,
	session,
}: UseContext): Promise<UseResult> {
	const profile = await ProfileModel.findOne(
		{ userId: owner.userId },
		{ plusUntil: 1 },
		{ session }
	).lean();
	if (profile?.plusUntil && profile.plusUntil >= PLUS_LIFETIME) {
		throw new InventoryError(
			409,
			"PLUS_LIFETIME",
			"You already have lifetime Titan+. The pass was not used and is still in your inventory."
		);
	}
	await consume(owner, inventoryId, session, APPLIED);
	const now = Date.now();
	const current = profile?.plusUntil?.getTime() ?? 0;
	const base = Math.max(current, now);
	await ProfileModel.updateOne(
		{ userId: owner.userId },
		{ $set: { plusUntil: new Date(base + PLUS_GIFT_MS) } },
		{ session }
	);
	// The Discord Titan+ role follows within a minute or two.
	checkRolesOfUser(owner.userId, session);
	// The Titan+ title (#945) follows once the use is committed.
	syncRoleTitlesSoon(owner.userId, session);
	return {
		consumed: true,
		message:
			current > now
				? "Your Titan+ subscription was successfully extended by 1 month."
				: "Welcome to Titan+!",
	};
}

/** Item_Gift<N>: +$N.00 wallet credit. */
async function applyGiftCard(ctx: UseContext): Promise<UseResult> {
	const dollars = Number(GIFT_RE.exec(ctx.item.function ?? "")?.[1]);
	if (!(Number.isSafeInteger(dollars) && dollars > 0)) {
		throw notUsable();
	}
	await consume(ctx.owner, ctx.inventoryId, ctx.session, APPLIED);
	await credit(ctx.owner.userId, "credits", dollars * 100, {
		reason: "inventory.use.giftcard",
		ref: { id: String(ctx.inventoryId), type: "InventoryItem" },
		session: ctx.session,
	});
	return {
		consumed: true,
		message: `You have credited $${dollars}.00 to your wallet balance.`,
	};
}

/** Item_EXPPack<N>: +N XP, career and season, whatever boosts the player has (#2050). */
async function applyExpPack(ctx: UseContext): Promise<UseResult> {
	const exp = Number(EXP_RE.exec(ctx.item.function ?? "")?.[1]);
	if (!(Number.isSafeInteger(exp) && exp > 0)) {
		throw notUsable();
	}
	const used = await consume(ctx.owner, ctx.inventoryId, ctx.session, APPLIED);
	await raiseCareerXp({
		flat: true,
		line: {
			meta: { itemId: String(ctx.item._id), serial: used.serial ?? null },
			reason: "inventory.use.exppack",
			ref: { id: String(ctx.inventoryId), type: "InventoryItem" },
		},
		milliXp: exp * MILLI_XP,
		session: ctx.session,
		userId: ctx.owner.userId,
	});
	await recordXpDay(ctx.owner.steamId, exp, "other", ctx.session);
	await addSeasonXp({
		now: new Date(),
		session: ctx.session,
		steamId: ctx.owner.steamId,
		userId: ctx.owner.userId,
		xp: exp,
	});
	return {
		consumed: true,
		message: expPackMessage(exp),
	};
}

/**
 * Item_RedPacket (#187): opened for a random amount of credits, one fair
 * draw from the published odds (@hype/contracts/lunar-new-year). It opens
 * any time, not only in the festival, so a kept or gifted packet never spoils.
 */
async function applyRedPacket(ctx: UseContext): Promise<UseResult> {
	await consume(ctx.owner, ctx.inventoryId, ctx.session, {
		event: "used",
		via: "opened",
	});
	const cents = drawRedPacket();
	await credit(ctx.owner.userId, "credits", cents, {
		meta: { cents },
		reason: "inventory.use.redpacket",
		ref: { id: String(ctx.inventoryId), type: "InventoryItem" },
		session: ctx.session,
	});
	return {
		consumed: true,
		message: `Your red packet held ${formatCredits(cents)}. Happy Lunar New Year!`,
	};
}

/** Item_GoldenKey (#1050): the next chest rolls twice; refused while one waits. */
async function applyGoldenKey({
	inventoryId,
	owner,
	session,
}: UseContext): Promise<UseResult> {
	if (!(await armGoldenKey(owner.userId, session))) {
		throw new InventoryError(400, "GOLDEN_KEY_ARMED", GOLDEN_KEY_ARMED_MESSAGE);
	}
	await consume(owner, inventoryId, session, APPLIED);
	return { consumed: true, message: GOLDEN_KEY_READY_MESSAGE };
}

/**
 * Item_CheatCode_doublexp (#264): the same code the game starts through
 * `store.use`. Refused, and kept, when it already runs for the longest time.
 */
async function applyDoubleXp({
	inventoryId,
	item,
	owner,
	session,
}: UseContext): Promise<UseResult> {
	const def = cheatCodeOf(item.function ?? "");
	if (!def) {
		throw notUsable();
	}
	const profile = await ProfileModel.findOne(
		{ userId: owner.userId },
		{ name: 1 },
		{ session }
	).lean();
	const now = new Date();
	const code = await runPersonalCode({
		def,
		eventId: `site:${String(inventoryId)}`,
		name: profile?.name ?? "",
		now,
		owner: {
			steamId: owner.steamId,
			userId: new mongoose.Types.ObjectId(String(owner.userId)),
		},
		serverId: null,
		session,
	});
	if (!code) {
		throw new InventoryError(400, "CHEAT_CAPPED", cheatCappedMessage(def));
	}
	await consume(owner, inventoryId, session, APPLIED);
	const minutes = Math.round((code.expiresAt * 1000 - now.getTime()) / 60_000);
	return {
		consumed: true,
		message: `${def.name} is on. All XP you earn counts twice for the next ${minutes} minutes.`,
	};
}

function applyHandler(
	fn: string
): ((ctx: UseContext) => Promise<UseResult>) | null {
	if (fn === GOLDEN_KEY_FUNCTION) {
		return applyGoldenKey;
	}
	if (isDoubleXpFunction(fn)) {
		return applyDoubleXp;
	}
	if (fn === SHELF_EXPANDER_FUNCTION) {
		return applyShelfExpander;
	}
	if (fn === "Item_Refund") {
		return applyRefund;
	}
	if (fn === RED_PACKET_FUNCTION) {
		return applyRedPacket;
	}
	if (fn === "Item_Mystery") {
		return applyMysteryBundle;
	}
	if (fn.includes("Item_Gift")) {
		return fn.includes("Plus") ? applyPlusGift : applyGiftCard;
	}
	if (fn.includes("Item_EXPPack")) {
		return applyExpPack;
	}
	return null;
}

/**
 * use_item.php: Shelf Expanders, refunds, mystery bundle, gift cards, Titan+ gift,
 * EXP packs, the Double XP code. Every other cheat code switches on an in-game
 * effect, so the website refuses it without consuming the unit (the game uses
 * them through `store.use`).
 */
export function applyItem(
	owner: Owner,
	inventoryId: Id,
	origin: UseOrigin = {}
): Promise<UseResult> {
	return withTransaction(async (session) => {
		const { item } = await loadOwned(owner, inventoryId, session);
		assertNotCollectable(item, "use");
		const fn = item.function ?? "";
		if (isCheatCodeFunction(fn) && !isDoubleXpFunction(fn)) {
			throw new InventoryError(
				400,
				"NOT_USABLE",
				"Use this in game from your inventory. The item was not consumed."
			);
		}
		const handler = applyHandler(fn);
		if (!handler) {
			throw notUsable();
		}
		const result = await handler({
			inventoryId,
			item,
			origin,
			owner,
			session,
		});
		if (result.consumed) {
			await pruneLoadout(owner.userId, { itemIds: [item._id], session });
		}
		return result;
	});
}
