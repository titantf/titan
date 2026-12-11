import type { HistoryItem, HistoryPlayer } from "@hype/contracts/item-history";

// Made-up players and items that only set the layout of an item history or
// drops skeleton; they are never shown. Empty avatars load no picture.

const player = (name: string, steamId: string): HistoryPlayer => ({
	avatar: "",
	name,
	nameColor: "",
	private: false,
	steamId,
});

export const SAMPLE_HISTORY_PLAYERS: readonly HistoryPlayer[] = [
	player("Scoutmaster", "76561198000000001"),
	player("medic main", "76561198000000002"),
	player("Pyro Enjoyer", "76561198000000003"),
	player("heavyweight", "76561198000000004"),
];

const item = (id: string, name: string, quality: string): HistoryItem => ({
	id,
	image: "",
	name,
	quality,
	type: "item",
});

export const SAMPLE_HISTORY_ITEMS: readonly HistoryItem[] = [
	item("sample-1", "Strange Festive Scattergun", "Legendary"),
	item("sample-2", "Burning Team Captain", "Mythic"),
	item("sample-3", "Winter Crate", "Epic"),
	item("sample-4", "Golden Frying Pan", "Holy"),
];

/** The sample entry `n`, going round the list. */
export const sampleOf = <T>(list: readonly T[], n: number): T =>
	list[n % list.length] as T;
