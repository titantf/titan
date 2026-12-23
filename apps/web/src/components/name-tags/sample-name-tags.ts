// Made-up data for the dev preview page (/name-tag-slot-preview). Nothing
// here is a real player or a real item.

import type { Me } from "@hype/contracts/core";
import type {
	InventoryRow,
	LoadoutResponse,
	LoadoutSlotView,
} from "@hype/contracts/inventory";
import { itemTypeName } from "@hype/contracts/item-type-names";

import {
	type ChatPrefix,
	NAME_TAG_SLOT,
	type NameSelf,
	type NameSlots,
	type TagItem,
} from "@/components/name-tags/types";

export const SAMPLE_STATES = [
	"both",
	"empty",
	"no-tags",
	"long",
	"today",
	"signed-out",
	"live",
] as const;
export type SampleState = (typeof SAMPLE_STATES)[number];

const row = (
	n: number,
	name: string,
	quality: string,
	color: string
): InventoryRow => ({
	count: 1,
	description: "",
	favourite: n === 1,
	function: color,
	id: `sample-inv-${n}`,
	image: "images/items/name_tag.png",
	itemId: `sample-tag-${n}`,
	legacyId: null,
	limited: name.startsWith("Limited"),
	name,
	price: 25_000,
	quality,
	sale: 0,
	type: name.startsWith("Limited") ? "Limited Name Tag" : "Name Tag",
});

/** A starred name ("*") is the old way to say "print after the name". */
const OWNED: InventoryRow[] = [
	row(1, "Name Tag: Esquire", "Uncommon", "e7b53b"),
	row(2, "Name Tag: *of Dustbowl", "Rare", "86b94a"),
	row(3, "Limited Name Tag: Payload Pusher", "Epic", "a779d9"),
	row(4, "Name Tag: Sir", "Common", ""),
	row(5, "Name Tag: *the Unburnt", "Legendary", "2f9e8f"),
	row(6, "Name Tag: Cart Captain", "Uncommon", "c0566e"),
	row(7, "Name Tag: *Jr.", "Common", "b0c3d9"),
	row(8, "Name Tag: Grand Marshal of the Second Sawmill", "Mythic", "eb4b4b"),
];

const worn = (index: number): TagItem => {
	const tag = OWNED[index] as InventoryRow;
	return { ...tag, inventoryId: tag.id };
};

const SELF: NameSelf = {
	avatar: "/demo/avatars/03.svg",
	level: 42,
	name: "Kettle Drum",
	nameColor: "",
	steamId: "76561198000000001",
};

const PREFIX: ChatPrefix = { color: "5E98D9", text: "Lvl 42" };

export interface NameSample {
	hasBackSlot: boolean;
	owned: InventoryRow[];
	prefix: ChatPrefix;
	self: NameSelf;
	slots: NameSlots;
}

export function sampleNameTags(state: SampleState): NameSample {
	const base: NameSample = {
		hasBackSlot: true,
		owned: OWNED,
		prefix: PREFIX,
		self: SELF,
		slots: { back: worn(1), front: worn(0) },
	};
	switch (state) {
		case "empty":
			return { ...base, slots: { back: null, front: null } };
		case "no-tags":
			return { ...base, owned: [], slots: { back: null, front: null } };
		case "long":
			// A 30 letter name and the longest tag: more than any row has room for.
			return {
				...base,
				self: { ...SELF, name: "Kettle Drum, Second of Teufort" },
				slots: { back: worn(1), front: worn(7) },
			};
		case "today":
			// One slot, as the game is now: the starred tag prints after the name.
			return {
				...base,
				hasBackSlot: false,
				slots: { back: null, front: worn(1) },
			};
		default:
			return base;
	}
}

const SLOT_NUMBER = / \d$/;

const view = (
	group: string,
	label: string,
	slot: number,
	item: LoadoutSlotView["item"] = null
): LoadoutSlotView => ({
	category: label.replace(SLOT_NUMBER, ""),
	favourite: false,
	group,
	item,
	label: itemTypeName(label),
	poolSize: null,
	random: false,
	rolled: null,
	slot,
});

/** The loadout as the server would list it once the new slot exists. */
export const SAMPLE_LOADOUT: LoadoutResponse = {
	activePreset: 0,
	presets: [0, 1, 2, 3, 4, 5, 6, 7].map((preset) => ({
		preset,
		slots: [
			view("Cosmetics", "Badge", 10),
			view("Cosmetics", "Trail", 16),
			view("Cosmetics", "Dispenser Theme", 22),
			view("Cries", "Death Cry", 15),
			view("Cries", "Medic Cry", 7),
			{
				...view("Name", "Name Tag", NAME_TAG_SLOT.front, OWNED[0]),
				category: "Name Tag",
			},
			{
				...view("Name", "Name Tag (after name)", NAME_TAG_SLOT.back, OWNED[1]),
				category: "Name Tag",
			},
			view("Name", "Name Dye", 4),
			view("Name", "Chat Dye", 5),
			...[44, 45, 46, 47].map((slot, i) => ({
				...view("Passive Name Tags", `Passive Name Tag ${i + 1}`, slot),
				category: "Name Tag",
			})),
		],
	})),
};

export const SAMPLE_OPTIONS = { items: OWNED };

/** A signed-in viewer for the `live` state (the real loadout reads `useMe`). */
export const SAMPLE_ME: Me = {
	balances: { credits: 1_250_000, gems: 40, luckycoins: 0, tokens: 3 },
	level: SELF.level ?? 1,
	plus: false,
	profile: {
		activityStreak: 0,
		avatar: SELF.avatar,
		createdAt: null,
		daily: {},
		id: "sample-profile",
		legacyId: null,
		name: SELF.name,
		nameColor: "",
		plusUntil: null,
		score: 0,
		steamId: SELF.steamId,
		username: null,
	},
	seenBadges: [],
	unreadNotifications: 0,
	unviewedNotifications: 0,
	user: {
		id: "sample-user",
		image: null,
		name: SELF.name,
		role: "user",
		steamId: SELF.steamId,
	},
};
