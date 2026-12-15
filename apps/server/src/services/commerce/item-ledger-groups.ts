// Which ledger group an item history entry falls in, and which way it moved
// the player's items. Two forms of one table: `itemLedgerGroup` for a row in
// memory and `itemGroupFilter` for the `kind` filter in Mongo. They must
// agree on every entry (item-ledger.test.ts checks every event, origin and
// `via` against both), and every entry falls in exactly one group.
import type {
	ItemLedgerDirection,
	ItemLedgerGroup,
} from "@hype/contracts/item-ledger";

/** The fields of an entry the group and the direction read. */
export interface GroupedEntry {
	actorId?: unknown;
	event: string;
	fromUserId?: unknown;
	origin?: string | null;
	toUserId?: unknown;
	via?: string | null;
}

const SHOP_ORIGINS = ["shop", "refund"];
const REWARD_ORIGINS = ["drop", "chest", "craft", "reward", "event"];
const KNOWN_ORIGINS = [...SHOP_ORIGINS, "gift", "staff", ...REWARD_ORIGINS];
/** A game, giveaway, mystery box or Secret Santa parcel holding or paying out a copy. */
const HOLD_EVENTS = ["won", "locked", "unlocked"];
const MARKET_EVENTS = ["listed", "unlisted", "sold"];
const GONE_EVENTS = ["used", "destroyed"];
const SHOP_GONE_VIAS = ["shop-sell", "refund"];
const PLAYER_GONE_VIAS = [...SHOP_GONE_VIAS, "collection"];
const HOLD_VIAS = ["mysterybox", "giveaway", "secretsanta"];
const GROUPED_EVENTS = [
	"created",
	...MARKET_EVENTS,
	"traded",
	...HOLD_EVENTS,
	...GONE_EVENTS,
];

function createdGroup(origin: string | null | undefined): ItemLedgerGroup {
	if (SHOP_ORIGINS.includes(origin ?? "")) {
		return "shop";
	}
	if (origin === "gift") {
		return "gifts";
	}
	if (origin === "staff") {
		return "staff";
	}
	return REWARD_ORIGINS.includes(origin ?? "") ? "rewards" : "other";
}

function holdGroup(via: string | null | undefined): ItemLedgerGroup {
	if (via === "mysterybox") {
		return "market";
	}
	if (via === "giveaway") {
		return "rewards";
	}
	return via === "secretsanta" ? "gifts" : "casino";
}

function goneGroup(entry: GroupedEntry): ItemLedgerGroup {
	if (SHOP_GONE_VIAS.includes(entry.via ?? "")) {
		return "shop";
	}
	if (entry.via === "collection") {
		return "rewards";
	}
	return entry.actorId ? "staff" : "other";
}

export function itemLedgerGroup(entry: GroupedEntry): ItemLedgerGroup {
	const { event, via } = entry;
	if (event === "created") {
		return createdGroup(entry.origin);
	}
	if (MARKET_EVENTS.includes(event)) {
		return "market";
	}
	if (event === "traded") {
		if (via === "secretsanta") {
			return "gifts";
		}
		return via === "listing" ? "market" : "trades";
	}
	if (HOLD_EVENTS.includes(event)) {
		return holdGroup(via);
	}
	if (GONE_EVENTS.includes(event)) {
		return goneGroup(entry);
	}
	return "other";
}

const created = (origin: unknown) => ({ event: "created", origin });
const held = (via: unknown) => ({ event: { $in: HOLD_EVENTS }, via });
const gone = (via: unknown, actorId?: unknown) => ({
	event: { $in: GONE_EVENTS },
	via,
	...(actorId === undefined ? {} : { actorId }),
});

const FILTERS: Record<ItemLedgerGroup, Record<string, unknown>> = {
	casino: held({ $nin: HOLD_VIAS }),
	gifts: {
		$or: [
			created("gift"),
			{ event: "traded", via: "secretsanta" },
			held("secretsanta"),
		],
	},
	market: {
		$or: [
			{ event: { $in: MARKET_EVENTS } },
			{ event: "traded", via: "listing" },
			held("mysterybox"),
		],
	},
	other: {
		$or: [
			created({ $nin: KNOWN_ORIGINS }),
			gone({ $nin: PLAYER_GONE_VIAS }, null),
			{ event: { $nin: GROUPED_EVENTS } },
		],
	},
	rewards: {
		$or: [
			created({ $in: REWARD_ORIGINS }),
			held("giveaway"),
			gone("collection"),
		],
	},
	shop: {
		$or: [created({ $in: SHOP_ORIGINS }), gone({ $in: SHOP_GONE_VIAS })],
	},
	staff: {
		$or: [created("staff"), gone({ $nin: PLAYER_GONE_VIAS }, { $ne: null })],
	},
	trades: { event: "traded", via: { $nin: ["secretsanta", "listing"] } },
};

/** The Mongo filter of one group (the `kind` of GET …/ledger/items). */
export const itemGroupFilter = (
	group: ItemLedgerGroup
): Record<string, unknown> => FILTERS[group];

const NO_MOVE = new Set(["listed", "unlisted", "locked", "unlocked"]);

/** What the entry did to `userId`'s items (see ITEM_LEDGER_DIRECTIONS). */
export function itemLedgerDirection(
	entry: GroupedEntry,
	userId: string
): ItemLedgerDirection {
	if (GONE_EVENTS.includes(entry.event)) {
		return "out";
	}
	if (NO_MOVE.has(entry.event) || !GROUPED_EVENTS.includes(entry.event)) {
		return "none";
	}
	if (String(entry.toUserId ?? "") === userId) {
		return "in";
	}
	return String(entry.fromUserId ?? "") === userId ? "out" : "none";
}
