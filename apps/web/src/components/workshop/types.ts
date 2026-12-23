// Response shapes of /api/workshop/* live in @hype/contracts/workshop; this
// module re-exports them next to UI-only constants.
import type { ReviewResult, WorkshopType } from "@hype/contracts/workshop";

export type * from "@hype/contracts/workshop";

export const WORKSHOP_TYPES: WorkshopType[] = [
	"Item",
	"Weapon",
	"Map",
	"Mission",
	"Other",
];
export const RARITIES = [
	"Common",
	"Uncommon",
	"Rare",
	"Epic",
	"Legendary",
	"Mythic",
	"Sacred",
	"Exotic",
	"Corrupted",
	"Lost",
] as const;
export const WEAPON_SLOTS = ["Primary", "Secondary", "Melee", "PDA"] as const;
export const TF2_CLASSES = [
	"All-Class",
	"Scout",
	"Soldier",
	"Pyro",
	"Demoman",
	"Heavy",
	"Engineer",
	"Medic",
	"Sniper",
	"Spy",
] as const;
export const STATUS_OPTIONS: { label: string; value: ReviewResult }[] = [
	{ label: "Pending", value: "pending" },
	{ label: "Accepted", value: "accepted" },
	{ label: "Needs changes", value: "changes" },
	{ label: "Closed", value: "closed" },
	{ label: "Closed by Mod", value: "closed_mod" },
];
/**
 * Top = net score, Best = the Wilson lower bound of the upvote share (a few
 * votes do not beat a proven favourite). "Least viewed" and "Worst rated"
 * are gone from the list; the API still takes them for old links.
 */
export const SORT_OPTIONS = [
	{ label: "Top", value: "top" },
	{ label: "Best", value: "best" },
	{ label: "New", value: "new" },
	{ label: "Most favourited", value: "favourites" },
	{ label: "Most viewed", value: "popular" },
	{ label: "Oldest", value: "old" },
	{ label: "A to Z", value: "A-Z" },
	{ label: "Z to A", value: "Z-A" },
] as const;
