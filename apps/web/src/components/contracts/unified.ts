/**
 * One view model for everything the Contracts hub shows: new daily and
 * weekly contracts, quests, challenge sets, Novus missions, community goals,
 * the old contract board and the gem dailies. The shape is Engineering's
 * `UniversalContract` from GET /api/contracts/feed (Shared/hype-contracts-
 * feed.md), so the hub reads the feed as is once it ships. Until then the
 * adapters in ./adapters build the same shape from each feature's own API.
 *
 * Pure: no React, no API calls, so the tab, filter and sort rules are tested
 * in unified.test.ts.
 */

export type ContractSource =
	| "daily"
	| "weekly"
	| "quest"
	| "challenge"
	| "mission"
	| "community"
	| "board"
	| "gem";

export type ContractStatus = "available" | "active" | "done" | "expired";

export type ContractRewardKind =
	| "credits"
	| "xp"
	| "passXp"
	| "gems"
	| "item"
	| "crate";

export interface ContractRewardLine {
	amount: number;
	itemId?: string;
	kind: ContractRewardKind;
	label?: string;
	/**
	 * Item rarity for the rimmed chip. NOT in the feed shape yet (asked of
	 * Engineering); optional, so a feed item without it still type checks.
	 */
	quality?: string | null;
}

export type ContractActionKind = "accept" | "claim" | "reroll" | "open";

export interface ContractAction {
	/** Null: no button; a non-empty label is shown as a plain note. */
	kind: ContractActionKind | null;
	label: string;
}

export interface UnifiedContract {
	/** The one clear button. */
	action: ContractAction;
	completedAt: string | null;
	/** The old detail page, for anything the hub does not do itself. */
	detailHref: string | null;
	difficulty: "easy" | "medium" | "hard" | "elite" | null;
	/** Drives "time left" and "ending soon". */
	expiresAt: string | null;
	/** Christmas pool. */
	festive?: boolean;
	goal: number;
	/** "<source>:<native id>" */
	id: string;
	map?: string | null;
	/** A plain sentence. */
	objective: string;
	/** goal 0: no numeric progress (a mission, a gem task). */
	progress: number;
	rewards: ContractRewardLine[];
	source: ContractSource;
	startsAt: string | null;
	status: ContractStatus;
	tf2Class?: string | null;
	title: string;
	unit?: string;
}

/** Engineering's name for the same shape. */
export type UniversalContract = UnifiedContract;

/** GET /api/contracts/feed */
export interface ContractsFeedSummary {
	active: number;
	doneToday: number;
	nextResetAt: string;
}
export interface ContractsFeed {
	items: UnifiedContract[];
	summary: ContractsFeedSummary;
}

export const SOURCE_LABEL: Record<ContractSource, string> = {
	board: "Board",
	challenge: "Campaign",
	community: "Community",
	daily: "Daily",
	gem: "Gem task",
	mission: "Mission",
	quest: "Daily contract",
	weekly: "Weekly",
};

export const NO_ACTION: ContractAction = { kind: null, label: "" };

/** Builds the unified id. */
export const unifiedId = (source: ContractSource, id: string): string =>
	`${source}:${id}`;

/** The underlying feature's id back out of a unified id. */
export function sourceId(contract: Pick<UnifiedContract, "id">): string {
	const i = contract.id.indexOf(":");
	return i === -1 ? contract.id : contract.id.slice(i + 1);
}

export const isDone = (c: Pick<UnifiedContract, "status">): boolean =>
	c.status === "done";

/** Still something to do: on it, or there to take. */
export const isOpen = (c: Pick<UnifiedContract, "status">): boolean =>
	c.status === "active" || c.status === "available";

/** A bar is drawn only for numbers you hold (not for offers). */
export const hasBar = (c: Pick<UnifiedContract, "goal" | "status">): boolean =>
	c.goal > 0 && c.status !== "available";

/* -------------------------------------------------------------------------- */
/* Time                                                                       */
/* -------------------------------------------------------------------------- */

const DAY_MS = 86_400_000;

/** Next 00:00 UTC after `now`, when the daily things turn over. */
export function nextUtcMidnight(now: number): number {
	return Math.floor(now / DAY_MS) * DAY_MS + DAY_MS;
}

/** Same UTC day. */
export function sameUtcDay(
	iso: string | null | undefined,
	now: number
): boolean {
	if (!iso) {
		return false;
	}
	const t = Date.parse(iso);
	return (
		Number.isFinite(t) && Math.floor(t / DAY_MS) === Math.floor(now / DAY_MS)
	);
}

function expiresMs(c: Pick<UnifiedContract, "expiresAt">): number | null {
	if (!c.expiresAt) {
		return null;
	}
	const t = Date.parse(c.expiresAt);
	return Number.isFinite(t) ? t : null;
}

/** Open, and runs out before the day turns over. */
export function endsToday(
	c: Pick<UnifiedContract, "expiresAt" | "status">,
	now: number
): boolean {
	const t = expiresMs(c);
	return isOpen(c) && t !== null && t > now && t <= nextUtcMidnight(now);
}

/** Runs out after today but within 8 days: this week's business. */
function endsThisWeek(
	c: Pick<UnifiedContract, "expiresAt">,
	now: number
): boolean {
	const t = expiresMs(c);
	return t !== null && t > nextUtcMidnight(now) && t <= now + 8 * DAY_MS;
}

/** No deadline, or one more than 8 days out (a season goal). */
function endsAfterAWeek(
	c: Pick<UnifiedContract, "expiresAt">,
	now: number
): boolean {
	const t = expiresMs(c);
	return t === null || t > now + 8 * DAY_MS;
}

/* -------------------------------------------------------------------------- */
/* Tabs                                                                       */
/* -------------------------------------------------------------------------- */

export const HUB_TABS = [
	"today",
	"week",
	"quests",
	"challenges",
	"missions",
	"all",
] as const;
export type HubTab = (typeof HUB_TABS)[number];

export const TAB_LABEL: Record<HubTab, string> = {
	all: "All",
	challenges: "Campaign",
	missions: "Missions",
	quests: "Daily contracts",
	today: "Today",
	week: "This week",
};

/** `?tab=` to a tab; anything unknown is Today. */
export function parseHubTab(value: string | string[] | undefined): HubTab {
	const v = Array.isArray(value) ? value[0] : value;
	return (HUB_TABS as readonly string[]).includes(v ?? "")
		? (v as HubTab)
		: "today";
}

/**
 * Today: daily contracts, gem tasks (a weekly gem reward, such as playtime,
 * goes to This week) and anything open that ends before 00:00 UTC.
 * This week: weekly contracts, the weekly community goal (not the season
 * one) and weekly gem rewards.
 */
export function inTab(c: UnifiedContract, tab: HubTab, now: number): boolean {
	switch (tab) {
		case "all":
			return true;
		case "today":
			return (
				c.source === "daily" ||
				(c.source === "gem" && !endsThisWeek(c, now)) ||
				endsToday(c, now)
			);
		case "week":
			return (
				c.source === "weekly" ||
				(c.source === "community" && !endsAfterAWeek(c, now)) ||
				(c.source === "gem" && endsThisWeek(c, now))
			);
		case "quests":
			return c.source === "quest" || c.source === "board";
		case "challenges":
			return c.source === "challenge";
		case "missions":
			return c.source === "mission";
		default:
			return false;
	}
}

/* -------------------------------------------------------------------------- */
/* Filter and sort                                                            */
/* -------------------------------------------------------------------------- */

export const HUB_FILTERS = ["any", "active", "available", "done"] as const;
export type HubFilter = (typeof HUB_FILTERS)[number];

export const FILTER_LABEL: Record<HubFilter, string> = {
	active: "Active",
	any: "Everything",
	available: "Available",
	done: "Done",
};

export function matchesFilter(
	c: Pick<UnifiedContract, "status">,
	filter: HubFilter
): boolean {
	return filter === "any" || c.status === filter;
}

export type HubSort = "ending" | "closest";

export const SORT_LABEL: Record<HubSort, string> = {
	closest: "Closest to done",
	ending: "Ending soon",
};

/** 0..1, or null without numbers you hold. */
export function completion(
	c: Pick<UnifiedContract, "progress" | "goal" | "status">
): number | null {
	if (c.status === "done") {
		return 1;
	}
	if (!hasBar(c)) {
		return null;
	}
	return Math.min(Math.max(c.progress / c.goal, 0), 1);
}

/** Active first, then available, then done, then expired. */
const STATUS_RANK: Record<ContractStatus, number> = {
	active: 0,
	available: 1,
	done: 2,
	expired: 3,
};

/**
 * Ending soon: the soonest deadline first, then the ones with none. Closest
 * to done: the furthest along first. Either way active before available
 * before done, and the title breaks a tie. Returns a new array.
 */
export function sortContracts(
	list: readonly UnifiedContract[],
	sort: HubSort,
	now: number
): UnifiedContract[] {
	const ends = (c: UnifiedContract) => {
		const t = expiresMs(c);
		return t !== null && t > now ? t : Number.POSITIVE_INFINITY;
	};
	return list.toSorted((a, b) => {
		const rank = STATUS_RANK[a.status] - STATUS_RANK[b.status];
		if (rank !== 0) {
			return rank;
		}
		if (sort === "ending") {
			const ea = ends(a);
			const eb = ends(b);
			if (ea !== eb) {
				return ea < eb ? -1 : 1;
			}
		} else {
			const ca = completion(a) ?? -1;
			const cb = completion(b) ?? -1;
			if (ca !== cb) {
				return cb - ca;
			}
		}
		return a.title.localeCompare(b.title);
	});
}

/* -------------------------------------------------------------------------- */
/* Summary                                                                    */
/* -------------------------------------------------------------------------- */

/** The feed's summary, worked out from the items (the adapter path). */
export function summarize(
	list: readonly UnifiedContract[],
	now: number
): ContractsFeedSummary {
	let next = nextUtcMidnight(now);
	for (const c of list) {
		if (!(isOpen(c) && inTab(c, "today", now))) {
			continue;
		}
		const t = expiresMs(c);
		if (t !== null && t > now && t < next) {
			next = t;
		}
	}
	return {
		active: list.filter((c) => c.status === "active").length,
		doneToday: list.filter((c) => isDone(c) && sameUtcDay(c.completedAt, now))
			.length,
		nextResetAt: new Date(next).toISOString(),
	};
}

/**
 * "4 active, 2 done today, next reset in 7h 12m". Signed out:
 * "37 open to everyone, next reset in 7h 12m". `resetIn` is the countdown
 * text, or null once it is due.
 */
export function summaryLine(
	s: ContractsFeedSummary,
	resetIn: string | null,
	viewer: { signedIn: boolean; available: number }
): string {
	const parts = viewer.signedIn
		? [`${s.active} active`, `${s.doneToday} done today`]
		: [`${viewer.available} open to everyone`];
	parts.push(resetIn ? `next reset in ${resetIn}` : "reset due now");
	return parts.join(", ");
}
