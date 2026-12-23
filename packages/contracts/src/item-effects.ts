// The text-carrying item types: Prefix Divider, Hud Title, Join, Join Team
// and Leave Message, Death Card, Spectator Tag and Dead Tag (owner seq 2119),
// Chat Bubble (owner seq 2286) and Gravestone Message (#255). One registry:
// the server's loadout slots, the game contract's slot keys, the web and the
// generated SourcePawn include (`bun run game:gen-sp`) all read ITEM_EFFECTS. Limits agreed with Designer
// on 1 Dec 2026. The checks of a function or a text are in
// item-effect-functions.ts.
//
// Function format of every type: `#RRGGBB|<text>`.
// - the colour is one of ITEM_TEXT_PALETTE; an empty colour (`|<text>`) is
//   white;
// - the text is plain (item-text-rules.ts) and within the type's limits;
//   templates may hold `{name}` (required) and `{team}` (Join Team Message);
// - Prefix Divider: the text is 1 to 3 symbols of DIVIDER_SYMBOLS;
// - an empty text (`#RRGGBB|`) is a blank item: its owner writes their own
//   text on the website, checked by the same rules. Prefix Divider and Chat
//   Bubble items are never blank (a bubble is a phrase written by staff).

export type ItemEffectKind = "divider" | "text" | "template" | "phrase";

export interface ItemEffectSlot {
	/** Snapshot key (`loadout.slots.<key>`). */
	key: string;
	label: string;
	/** Loadout slot id (LoadoutSlot.slot), after the name tag slot (60). */
	slot: number;
}

export interface ItemEffectSpec {
	/** Loadout group on the website. */
	group: "Chat" | "HUD" | "Messages" | "Chat Bubbles";
	kind: ItemEffectKind;
	label: string;
	/** Longest text (characters; symbols for Prefix Divider). */
	maxLength: number;
	/** Whether a blank item lets its owner write the text. */
	personal: boolean;
	/** Placeholders the text may use. */
	placeholders: readonly ("name" | "team")[];
	/** Only Titan+ members write their own text; it is kept but not shown while Titan+ is off. */
	plusText?: boolean;
	/** Placeholders the text must use. */
	required: readonly ("name" | "team")[];
	/** Loadout slots of the type (one, or the eight Chat Bubble quick slots). */
	slots: readonly ItemEffectSlot[];
	/** The store item type (`StoreItem.type`). */
	type: string;
	/** Where the effect shows, for people. */
	where: string;
}

export const PREFIX_DIVIDER_MAX_SYMBOLS = 3;
export const HUD_TITLE_MAX = 24;
export const ITEM_MESSAGE_MAX = 64;
export const DEATH_QUOTE_MAX = 80;
export const ITEM_TAG_MAX = 10;
export const CHAT_BUBBLE_MAX = 32;
export const GRAVESTONE_MESSAGE_MAX = 64;

/** A player's Join Team Message shows at most once per this many seconds. */
export const TEAM_MESSAGE_COOLDOWN_SECONDS = 30;
/** Join and Leave Messages of one player show at most once per this many seconds (reconnects). */
export const JOIN_LEAVE_COOLDOWN_SECONDS = 120;
/** How long the Death Card stays on the killer's screen. */
export const DEATH_CARD_SECONDS = 4;
/** How long a Chat Bubble stays above the head. */
export const CHAT_BUBBLE_SECONDS = 4;
/** One Chat Bubble per player per this many seconds. */
export const CHAT_BUBBLE_COOLDOWN_SECONDS = 5;
/** Players farther away than this (Hammer units) do not see a bubble. */
export const CHAT_BUBBLE_RANGE = 1200;
/** How long a gravestone stands where its owner died. */
export const GRAVESTONE_SECONDS = 20;
/** Gravestones standing at once on one server; a new one takes the oldest one's place. */
export const GRAVESTONE_SERVER_CAP = 12;

/** Symbols a Prefix Divider may use (each renders in the TF2 chat font). */
export const DIVIDER_SYMBOLS = [
	":",
	"|",
	">",
	"»",
	"›",
	"~",
	"-",
	"=",
	"•",
	"·",
	"*",
	"+",
	"★",
	"☆",
	"♦",
	"♥",
	"♪",
	"✦",
	"➤",
	"→",
] as const;

const one = (key: string, label: string, slot: number): ItemEffectSlot[] => [
	{ key, label, slot },
];

/** Chat Bubble quick slots 1 to 8 (`chatbubble1`..`chatbubble8`, slots 69-76). */
const CHAT_BUBBLE_SLOTS: ItemEffectSlot[] = Array.from(
	{ length: 8 },
	(_, i) => ({
		key: `chatbubble${i + 1}`,
		label: `Chat Bubble ${i + 1}`,
		slot: 69 + i,
	})
);

const TEXT = { personal: true, placeholders: [], required: [] } as const;
const NAME_ONLY = {
	personal: true,
	placeholders: ["name"],
	required: ["name"],
} as const;

export const ITEM_EFFECTS: readonly ItemEffectSpec[] = [
	{
		group: "Chat",
		kind: "divider",
		label: "Prefix Divider",
		maxLength: PREFIX_DIVIDER_MAX_SYMBOLS,
		personal: false,
		placeholders: [],
		required: [],
		slots: one("prefixdivider", "Prefix Divider", 61),
		type: "Prefix Divider",
		where: "In game chat, between your name and your message.",
	},
	{
		...TEXT,
		group: "HUD",
		kind: "text",
		label: "Hud Title",
		maxLength: HUD_TITLE_MAX,
		slots: one("hudtitle", "Hud Title", 62),
		type: "Hud Title",
		where: "In game, on the target HUD of teammates who aim at you.",
	},
	{
		...NAME_ONLY,
		group: "Messages",
		kind: "template",
		label: "Join Message",
		maxLength: ITEM_MESSAGE_MAX,
		slots: one("joinmessage", "Join Message", 63),
		type: "Join Message",
		where: "In game chat, to everyone, when you join a server.",
	},
	{
		group: "Messages",
		kind: "template",
		label: "Join Team Message",
		maxLength: ITEM_MESSAGE_MAX,
		personal: true,
		placeholders: ["name", "team"],
		required: ["name"],
		slots: one("jointeammessage", "Join Team Message", 64),
		type: "Join Team Message",
		where: "In game chat, to everyone, when you join a team.",
	},
	{
		...NAME_ONLY,
		group: "Messages",
		kind: "template",
		label: "Leave Message",
		maxLength: ITEM_MESSAGE_MAX,
		slots: one("leavemessage", "Leave Message", 65),
		type: "Leave Message",
		where: "In game chat, to everyone, when you leave a server.",
	},
	{
		...TEXT,
		group: "HUD",
		kind: "text",
		label: "Death Card",
		maxLength: DEATH_QUOTE_MAX,
		slots: one("deathcard", "Death Card", 66),
		type: "Death Card",
		where:
			"In game, on the screen of the player who kills you (in their chat when their target HUD is off).",
	},
	{
		...TEXT,
		group: "Chat",
		kind: "text",
		label: "Spectator Tag",
		maxLength: ITEM_TAG_MAX,
		slots: one("spectatortag", "Spectator Tag", 67),
		type: "Spectator Tag",
		where:
			"In game chat, instead of *SPEC* in front of your name while you spectate.",
	},
	{
		...TEXT,
		group: "Chat",
		kind: "text",
		label: "*DEAD* Tag",
		maxLength: ITEM_TAG_MAX,
		slots: one("deadtag", "*DEAD* Tag", 68),
		type: "Dead Tag",
		where:
			"In game chat, instead of *DEAD* in front of your name while you are dead.",
	},
	{
		group: "Chat Bubbles",
		kind: "phrase",
		label: "Chat Bubble",
		maxLength: CHAT_BUBBLE_MAX,
		personal: false,
		placeholders: [],
		required: [],
		slots: CHAT_BUBBLE_SLOTS,
		type: "Chat Bubble",
		where: `In game, above your head for players within ${CHAT_BUBBLE_RANGE} units when you use it from the !cb menu, and in chat.`,
	},
	{
		...TEXT,
		group: "Messages",
		kind: "text",
		label: "Gravestone Message",
		maxLength: GRAVESTONE_MESSAGE_MAX,
		plusText: true,
		slots: one("gravestone", "Gravestone Message", 80),
		type: "Gravestone Message",
		where:
			"In game, on the gravestone that stands where you die, for players who aim at it.",
	},
];

/** Every slot of every type, in registry order. */
export const ITEM_EFFECT_SLOTS: readonly (ItemEffectSlot & {
	spec: ItemEffectSpec;
})[] = ITEM_EFFECTS.flatMap((spec) => spec.slots.map((s) => ({ ...s, spec })));

const BY_TYPE_LONGEST_FIRST = [...ITEM_EFFECTS].sort(
	(a, b) => b.type.length - a.type.length
);

/** The effect type of a store item type ("Limited Hud Title" is a Hud Title), or null. */
export function itemEffectOf(
	type: string | null | undefined
): ItemEffectSpec | null {
	const t = (type ?? "").trim();
	if (!t) {
		return null;
	}
	return BY_TYPE_LONGEST_FIRST.find((s) => t.includes(s.type)) ?? null;
}

/** The effect type a loadout slot holds, or null. */
export const itemEffectBySlot = (slot: number): ItemEffectSpec | null =>
	ITEM_EFFECT_SLOTS.find((s) => s.slot === slot)?.spec ?? null;

const OUTER_STARS = /^\*+|\*+$/g;

/**
 * A Dead Tag or Spectator Tag as a chat line draws it: between stars, like
 * TF2's own words (titantf/titan#1535). "GHOST" and "*GHOST*" both give
 * "*GHOST*"; a tag without words gives `plain`. Only drawn: item names and
 * saved texts have no added stars, and the stars don't count towards
 * ITEM_TAG_MAX. In game: Titan_StarTag (titan/common/chat-state.inc).
 */
export function starTag(
	tag: string | null | undefined,
	plain: "*DEAD*" | "*SPEC*"
): string {
	const words = (tag ?? "").replace(OUTER_STARS, "");
	return words ? `*${words}*` : plain;
}

/** The effect type of a snapshot key (`deadtag`, `chatbubble3`), or null. */
export const itemEffectByKey = (key: string): ItemEffectSpec | null =>
	ITEM_EFFECT_SLOTS.find((s) => s.key === key)?.spec ?? null;
