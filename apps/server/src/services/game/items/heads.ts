// `items.head.keep` (#883): a player walked over the head a destroyed MvM
// robot left on the ground (titan-mvm). The head becomes a real inventory copy
// the way a kept weapon does (./weapons):
// - the definition is one StoreItem per robot class and size, found by its
//   `weaponKey` `head:<size>:<classType>` (`head:buster`, type
//   ROBOT_HEAD_ITEM_TYPE). ./head-items.ts adds them all, and a first keep
//   makes one that is missing; it can be traded, listed and given (#1718);
// - it is a game drop: item history and drops feed with origin `drop`, and
//   one found-items entry (method `drop`) in the event transaction.
// The head of a beaten Freak Fortress boss (#4163) comes the same way, with its
// own table (@hype/contracts/boss-heads) and a limit per player and day. The heads
// of Slender Fortress bosses (#4593, @hype/contracts/slender-heads) count for that
// same limit.
import {
	BOSS_HEADS,
	BOSS_HEADS_PER_DAY,
	type BossHead,
	bossHeadName,
	bossHeadOf,
	bossHeadText,
} from "@hype/contracts/boss-heads";
import type { ItemActivity } from "@hype/contracts/item-source";
import type { ItemQuality } from "@hype/contracts/items";
import {
	bossHeadPicture,
	robotHeadPicture,
	slenderHeadPicture,
} from "@hype/contracts/robot-heads";
import {
	SLENDER_HEADS,
	type SlenderHead,
	slenderHeadOf,
	slenderHeadText,
} from "@hype/contracts/slender-heads";
import { GamePlayerStateModel, StoreItemModel } from "@hype/db";
import {
	itemsHeadKeep,
	ROBOT_HEAD_ITEM_TYPE,
	type RobotHead,
	type RobotHeadSize,
} from "@hype/game-contract";

import { itemRefs } from "../../inventory/found";
import { createCopies } from "../../inventory/item-gateway";
import { invalidateItemCaches } from "../../inventory/staff-items/audit";
import { addGameFound, type GameFound, recordGameFound } from "../core/found";
import { causeServer } from "../core/item-cause";
import { registerEvent } from "../core/registry";
import type { ClientSession, ObjectId } from "../core/types";
import { utcDayKey } from "../economy/clock";
import { ownerOf } from "./common";

/** The sizes of robots; the bosses of the other modes have their own tables. */
type RobotSize = Exclude<RobotHeadSize, "ff2" | "sf">;

/** Rarity of a head by the robot it came from. */
const HEAD_QUALITY: Readonly<Record<RobotSize, ItemQuality>> = {
	boss: "Legendary",
	buster: "Rare",
	giant: "Epic",
	robot: "Uncommon",
};

/** TFClassType 1..9. */
const CLASS_NAMES = [
	"",
	"Scout",
	"Sniper",
	"Soldier",
	"Demoman",
	"Medic",
	"Heavy",
	"Pyro",
	"Spy",
	"Engineer",
] as const;

const SIZE_PREFIX: Readonly<Record<RobotSize, string>> = {
	boss: "Boss ",
	buster: "",
	giant: "Giant ",
	robot: "",
};

interface Robot {
	classType: number;
	size: RobotSize;
}

/** The definition key of a head. Every Sentry Buster has the same head. */
const robotHeadKey = (head: Robot): string =>
	head.size === "buster"
		? "head:buster"
		: `head:${head.size}:${head.classType}`;

/** "Giant Soldier": the robot a head came from. */
const robotName = (head: Robot): string =>
	head.size === "buster"
		? "Sentry Buster"
		: `${SIZE_PREFIX[head.size]}${CLASS_NAMES[head.classType] ?? ""} Robot`;

const headText = (robot: string, article: string): string =>
	`The head of ${article} ${robot}, taken from its wreck in Mann vs. Machine.`;

/** What a head's definition says. */
export interface HeadLook {
	description: string;
	image: string;
	key: string;
	name: string;
	/** The text of definitions made before #3247, which is put right. */
	oldText?: string;
	quality: ItemQuality;
}

function robotHeadLook(head: Robot): HeadLook {
	const robot = robotName(head);
	const an = robot.startsWith("E");
	return {
		description: headText(robot, an ? "an" : "a"),
		image: robotHeadPicture(head.size, head.classType),
		key: robotHeadKey(head),
		name: `${robot} Head`,
		// The Engineer's was made with "a Engineer Robot".
		...(an ? { oldText: headText(robot, "a") } : {}),
		quality: HEAD_QUALITY[head.size],
	};
}

const bossHeadLook = (boss: BossHead): HeadLook => ({
	description: bossHeadText(boss),
	image: bossHeadPicture(boss.key),
	key: `head:ff2:${boss.key}`,
	name: bossHeadName(boss),
	quality: boss.quality,
});

const slenderHeadLook = (boss: SlenderHead): HeadLook => ({
	description: slenderHeadText(boss),
	image: slenderHeadPicture(boss.key),
	key: `head:sf:${boss.key}`,
	name: bossHeadName(boss),
	quality: boss.quality,
});

/** Every head there is: of each robot, and of the bosses of both modes. */
export const allHeadLooks = (): HeadLook[] => [
	...(["robot", "giant", "boss"] as const).flatMap((size) =>
		CLASS_NAMES.flatMap((name, classType) =>
			name ? [robotHeadLook({ classType, size })] : []
		)
	),
	robotHeadLook({ classType: 4, size: "buster" }),
	...BOSS_HEADS.map(bossHeadLook),
	...SLENDER_HEADS.map(slenderHeadLook),
];

/** The store item of a head. */
export const headDefinition = ({
	description,
	image,
	key,
	name,
	quality,
}: HeadLook) => ({
	description,
	image,
	isGiftable: true,
	isMarketable: true,
	isTradable: true,
	name,
	price: 0,
	quality,
	type: ROBOT_HEAD_ITEM_TYPE,
	weaponKey: key,
});

/** The look of the head that was sent; none for a boss without a head. */
function headLook({ boss, classType, size }: RobotHead): HeadLook | null {
	if (size === "sf") {
		const slender = slenderHeadOf(boss);
		return slender ? slenderHeadLook(slender) : null;
	}
	if (size !== "ff2") {
		return robotHeadLook({ classType, size });
	}
	const known = bossHeadOf(boss);
	return known ? bossHeadLook(known) : null;
}

/** What the player did, for the item's history. */
function headActivity(size: RobotHeadSize): ItemActivity {
	if (size === "sf") {
		return "slender-head";
	}
	return size === "ff2" ? "boss-head" : `robot-head-${size}`;
}

/** Counts one more boss head on the player's day; false when the day is full. */
async function countBossHead(
	steamId: string,
	day: string,
	session: ClientSession
): Promise<boolean> {
	const state = await GamePlayerStateModel.findOne(
		{ steamId },
		{ accrual: 1 },
		{ session }
	).lean<{ accrual?: { bossHeadDay?: string; bossHeads?: number } }>();
	const { bossHeadDay, bossHeads = 0 } = state?.accrual ?? {};
	const kept = bossHeadDay === day ? bossHeads : 0;
	if (kept >= BOSS_HEADS_PER_DAY) {
		return false;
	}
	await GamePlayerStateModel.updateOne(
		{ steamId },
		{
			$set: { "accrual.bossHeadDay": day, "accrual.bossHeads": kept + 1 },
			$setOnInsert: { steamId },
		},
		{ session, upsert: true }
	);
	return true;
}

interface HeadDef {
	_id: ObjectId;
	description?: string | null;
	name: string;
	quality: string;
}

const DEF_FIELDS = { _id: 1, description: 1, name: 1, quality: 1 };

/**
 * The definition of a head; a missing one is made in the event transaction.
 * Two first keeps racing on the unique key conflict as transactions: the loser
 * re-runs and finds the winner's definition.
 */
async function ensureHeadDef(
	look: HeadLook,
	session: ClientSession
): Promise<HeadDef> {
	const { description, key, oldText } = look;
	const existing = await StoreItemModel.findOne(
		// `$type` as in the partial unique index, so the query can use it.
		{ weaponKey: { $eq: key, $type: "string" } },
		DEF_FIELDS,
		{ session }
	).lean<HeadDef>();
	if (existing) {
		// Any other text is staff's.
		if (oldText && existing.description === oldText) {
			await StoreItemModel.updateOne(
				{ _id: existing._id },
				{ $set: { description } },
				{ session }
			);
			invalidateItemCaches();
		}
		return existing;
	}
	const [doc] = await StoreItemModel.create([headDefinition(look)], {
		session,
	});
	if (!doc) {
		throw new Error(`robot head definition ${key} was not created`);
	}
	invalidateItemCaches();
	return { _id: doc._id, name: doc.name, quality: doc.quality };
}

export function registerHeadEvents(): void {
	registerEvent(itemsHeadKeep, async (ctx, payload, session) => {
		const owner = ownerOf(ctx);
		const look = headLook(payload);
		if (!look) {
			return ctx.reject("ITEM_NOT_FOUND", "This boss has no head.");
		}
		const isBoss = payload.size === "ff2" || payload.size === "sf";
		const day = utcDayKey(ctx.receivedAt);
		if (isBoss && !(await countBossHead(owner.steamId, day, session))) {
			return ctx.reject(
				"DAILY_LIMIT",
				`You can keep ${BOSS_HEADS_PER_DAY} boss heads a day. Come back tomorrow.`
			);
		}
		const def = await ensureHeadDef(look, session);
		const [ids] = await createCopies(
			[{ itemId: def._id, owner, quantity: 1 }],
			{
				activity: headActivity(payload.size),
				origin: "drop",
				ref: { id: ctx.gameEventId, type: "GameEvent" },
				server: await causeServer(ctx),
			},
			session
		);
		const inventoryId = ids?.[0];
		if (!inventoryId) {
			return ctx.reject("INTERNAL", "Robot head copy was not created");
		}
		ctx.budget("itemsOut", 1);
		const found: GameFound[] = [];
		addGameFound(found, { method: "drop" }, itemRefs([inventoryId], def._id));
		await recordGameFound(ctx, owner, found);
		ctx.touch(owner.steamId, "inventory");
		ctx.audit({
			inventoryId: String(inventoryId),
			robotHead: look.key,
		});
		return {
			inventoryId: String(inventoryId),
			name: def.name,
			quality: def.quality,
		};
	});
}
