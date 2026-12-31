// The tabs of the one Contracts page (titantf/titan#62). Four of them are big
// (#1667): Market (the API's jobs), Side Hustle, Elite (class contracts) and
// Guild (what the player's guild works on, #1655). In the quiet bar on top
// they are one entry, "Contracts", beside Daily (the ones that drop while you
// play), Campaign (long-running sets), the community contract (one goal for
// everyone, #1504) and the team contracts the servers run (#1251). The guild,
// community and team tabs list no contracts of the player's own, so they have
// no contract kinds and no filters of the hub. Each tab is its own address
// under /contracts. The hub API answers with every contract at once; a tab shows only its kinds, so its filters, counts and
// empty states are about that tab alone. The enum values ("quest",
// "challenge", "job") are the API's and stay as they are.
import {
	DEFAULT_STATUS,
	type HubView,
	hasViewParams,
	type QueryInput,
	viewFromQuery,
	viewToQuery,
} from "@hype/contracts/contracts-hub-view";

import type { ContractKind, ContractsHub, HubContract } from "./types";

/** The board: the big tabs that list contracts of the hub API. */
export const BOARD_TABS = ["market", "side", "elite"] as const;
export type BoardTab = (typeof BOARD_TABS)[number];

/** The big tabs, in their order. Guild contracts come from the guild's API. */
export const BIG_TABS = [...BOARD_TABS, "guild"] as const;
export type BigTab = (typeof BIG_TABS)[number];

export const CONTRACTS_TABS = [...BOARD_TABS, "daily", "campaign"] as const;
export type ContractsTab = (typeof CONTRACTS_TABS)[number];
/** The tabs that are a list with a side panel: Daily and Campaign. */
export type ListTab = Exclude<ContractsTab, BoardTab>;

/** Every tab with an address of its own. */
export const HEADER_TABS = [
	...BIG_TABS,
	"daily",
	"campaign",
	"community",
	"team",
] as const;
export type HeaderTab = (typeof HEADER_TABS)[number];

/** The quiet bar on top: "market" stands for all the big tabs. */
export const BAR_TABS = [
	"market",
	"daily",
	"campaign",
	"community",
	"team",
] as const satisfies readonly HeaderTab[];

export const isBoardTab = (tab: string): tab is BoardTab =>
	(BOARD_TABS as readonly string[]).includes(tab);

export const isBigTab = (tab: string): tab is BigTab =>
	(BIG_TABS as readonly string[]).includes(tab);

/** Where each tab lives. Bare /contracts opens Market (or the saved tab). */
export const TAB_HREF = {
	campaign: "/contracts/campaign",
	community: "/contracts/community",
	daily: "/contracts/daily",
	elite: "/contracts/elite",
	guild: "/contracts/guild",
	market: "/contracts/market",
	side: "/contracts/side",
	team: "/contracts/team",
} as const satisfies Record<HeaderTab, string>;

/** Opens the saved tab, and then the address becomes that tab's own. */
const BARE_HREF = "/contracts";

/**
 * The Handler above the tabs (#1602), drawn by the layout. On the big tabs
 * the banner stands there instead (#1667), and on the bare address the page
 * knows which tab it opened, so there it is `isHandlerInPage`.
 */
export const isHandlerInLayout = (pathname: string): boolean =>
	pathname !== BARE_HREF && !BIG_TABS.some((tab) => TAB_HREF[tab] === pathname);

/** The same Handler above the tab a bare /contracts opened. */
export const isHandlerInPage = (pathname: string, tab: HeaderTab): boolean =>
	pathname === BARE_HREF && !isBigTab(tab);

/**
 * The tabs' names, short because the page is already called Contracts; the
 * sidebar and the phone menu use the same ones (config/nav-groups.ts, #1329).
 */
export const TAB_TITLE: Record<HeaderTab, string> = {
	campaign: "Campaign",
	community: "Community",
	daily: "Daily",
	elite: "Elite",
	guild: "Guild",
	market: "Market",
	side: "Side Hustle",
	team: "Team",
};

/**
 * The one plain line on what a tab is, for a new player: under the title, and
 * on the big tabs (where the banner says it) for search results only.
 */
export const TAB_LINE: Record<HeaderTab, string> = {
	campaign:
		"Long-running contract sets that count on their own while you play on our servers.",
	community:
		"One goal for everyone on our servers, new every week. Help and get paid.",
	daily:
		"Contracts that drop while you play on our servers. Finish them for credits and XP.",
	elite:
		"The hardest contracts on the board, for players who earned their rank.",
	guild:
		"The contracts your guild works on together this week, how far you are and what they pay.",
	market:
		"Take a contract from the Contract market, finish it in time, get paid.",
	side: "Quick favours from the Contract board: little work, a short clock, paid when you claim.",
	team: "Team Contracts start on a server during the match. Help your team win one and get paid.",
};

/** The contract kinds each tab shows (the API's enum values). */
export const TAB_KINDS = {
	campaign: ["challenge"],
	daily: ["quest"],
	elite: ["class"],
	market: ["job"],
	side: ["side"],
} as const satisfies Record<ContractsTab, readonly ContractKind[]>;

const inTab = (tab: ContractsTab, kind: ContractKind): boolean =>
	(TAB_KINDS[tab] as readonly ContractKind[]).includes(kind);

/** The viewer's guild contracts: they are on the Guild tab and on no other. */
export const guildContracts = (hub: ContractsHub): HubContract[] =>
	hub.contracts.filter((c) => c.guildContractId !== undefined);

/** Board contracts of any of its three tabs. */
export const onBoard = (kind: ContractKind): boolean =>
	BOARD_TABS.some((tab) => inTab(tab, kind));

/**
 * The tab a filter belongs on: the one tab that shows all its kinds. No kind,
 * or a mix of the board's (saved before they were tabs), is the Market; a mix
 * with others is Daily.
 */
export function tabOfView(
	view: Pick<HubView, "kind"> | null | undefined
): ContractsTab {
	const kinds = view?.kind ?? [];
	if (kinds.length === 0) {
		return "market";
	}
	const one = CONTRACTS_TABS.find((tab) => kinds.every((k) => inTab(tab, k)));
	return one ?? (kinds.every(onBoard) ? "market" : "daily");
}

/**
 * The view as the tab shows it: kinds of other tabs drop out, and every kind
 * of the tab picked reads as none picked (the shortest URL). The board's tabs
 * show every state in a section of its own, so they have no status filter.
 */
export function scopeView(view: HubView, tab: ContractsTab): HubView {
	const kind = view.kind.filter((k) => inTab(tab, k));
	return {
		...view,
		kind: kind.length === TAB_KINDS[tab].length ? [] : kind,
		status: isBoardTab(tab) ? [...DEFAULT_STATUS] : view.status,
	};
}

/**
 * The view as it is saved for the player: with the tab's kinds written out,
 * so a bare /contracts knows which tab to open next time.
 */
export function savedView(view: HubView, tab: ContractsTab): HubView {
	const scoped = scopeView(view, tab);
	return scoped.kind.length > 0
		? scoped
		: { ...scoped, kind: [...TAB_KINDS[tab]] };
}

/** The tab an address belongs to, or null for a page that is no hub tab. */
export const tabOfPath = (pathname: string): ContractsTab | null =>
	CONTRACTS_TABS.find((tab) => TAB_HREF[tab] === pathname) ?? null;

/** The tab's page URL for a view; the default view is the bare tab. */
export function tabViewHref(tab: ContractsTab, view: HubView): string {
	const qs = viewToQuery(scopeView(view, tab));
	return qs ? `${TAB_HREF[tab]}?${qs}` : TAB_HREF[tab];
}

/**
 * The hub with only the tab's contracts; guild ones are on the Guild tab
 * (#1655). The API's own filter answer covers every kind, so it is left out:
 * the page works the view out on the tab's list (the same shared code the API
 * runs). "Progress from the game" is about the tab's contracts too, not the
 * newest of any kind (#1434); a tab whose contracts have no such time (Daily)
 * does not show it.
 */
export function scopeHub(hub: ContractsHub, tab: ContractsTab): ContractsHub {
	const contracts = hub.contracts.filter(
		(c) => inTab(tab, c.kind) && c.guildContractId === undefined
	);
	const times = contracts.flatMap((c) => c.lastProgressAt ?? []).sort();
	return {
		...hub,
		contracts,
		syncedAt: times.at(-1) ?? null,
		view: undefined,
	};
}

/**
 * Where an old `/contracts?...` link goes when nothing before the page sent
 * it on (a mix of kinds, only a sort or a search): the tab of its kinds, with
 * the filter kept. Null when the link has no filter (the saved tab opens).
 */
export function legacyContractsHref(params: QueryInput): string | null {
	if (!hasViewParams(params)) {
		return null;
	}
	const view = viewFromQuery(params);
	return tabViewHref(tabOfView(view), view);
}
