// Mirrors apps/server/src/services/inventory/catalog.ts (static, display only).

export const ITEM_CATEGORIES = [
	"Miscellaneous",
	"Passive",
	"Consumable",
	"Battle Call",
	"Death Cry",
	"Medic Cry",
	"Name Tag",
	"Limited Name Tag",
	"Signature Name Tag",
	"Chat Dye",
	"Name Dye",
	"Ubercharge Reaction",
	"Taunt Reaction",
	"Charge Reaction",
	"Emote",
	"REM",
	"Trail",
	"Dispenser Theme",
	"Weapon",
	"Trading Card",
	"Chest",
	"Battle Pass",
	"Badge",
	"Event Coin",
	"Trash",
	"Prefix Divider",
	"Hud Title",
	"Join Message",
	"Join Team Message",
	"Leave Message",
	"Death Card",
	"Spectator Tag",
	"Dead Tag",
	"Chat Bubble",
] as const;

export const INVENTORY_ORDERS: [number, string][] = [
	[1, "Alphabetic (A-Z)"],
	[2, "Alphabetic (Z-A)"],
	[3, "Newest first"],
	[4, "Oldest first"],
	[5, "Highest price first"],
	[6, "Lowest price first"],
	[7, "Highest rarity first"],
	[8, "Lowest rarity first"],
];

export const PRESETS = ["A", "B", "C", "D", "E", "F", "G", "H"] as const;

/** Rarity colours live in the shared item module. */
export { QUALITY_RGB as QUALITY_COLORS, qualityColor } from "@/lib/items";

/** "/preview <legacy item id>" is what players paste in-game. */
export const previewCommand = (item: {
	itemId: string;
	legacyId: number | null;
}) => `/preview ${item.legacyId ?? item.itemId}`;

/** Completion in percent, or null for a section with nothing to collect. */
export const completionPercent = (count: number, total: number) =>
	total > 0 ? (count / total) * 100 : null;

/**
 * Progress is not an error: complete is green, anything else (including an
 * empty section) is muted — never red.
 */
export const percentTone = (percent: number | null) =>
	percent !== null && percent >= 100 ? "text-success" : "text-muted-foreground";

/** "42.00%", or "—" for an empty section. */
export const formatPercent = (percent: number | null) =>
	percent === null ? "—" : `${percent.toFixed(2)}%`;

/**
 * The series a collection page shows: only those with items in them. A
 * series with nothing to collect is left out, whatever its name says.
 */
export const visibleSections = <T extends { items: readonly unknown[] }>(
	sections: readonly T[]
): T[] => sections.filter((section) => section.items.length > 0);

/**
 * The default inventory view's first page (category Any, order 1, no
 * search). The server page fetches exactly this and hands it to
 * `InventoryBrowser` as `initialPage`.
 */
export const INVENTORY_FIRST_PAGE = {
	category: "Any",
	limit: 200,
	order: 1,
	page: 1,
} as const;
