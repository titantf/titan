// The tabs of the one Contracts page (titantf/titan#62): Daily contracts (the
// ones that drop while you play), Campaign contracts (long-running sets), the
// community contract (one goal for everyone, #1504), the team contracts the
// servers run (#1251) and the Contract market
// (board, side and class contracts; it keeps its first address,
// /contracts/bounties). The community and team tabs list no contracts of the
// player's own, so they are header tabs only and have no contract kinds. Each tab is
// its own address under /contracts. The hub API answers with every
// contract at once; a tab shows only its kinds, so its filters, counts and
// empty states are about that tab alone. The enum values ("quest",
// "challenge", "job") are the API's and stay as they are.
import {
	type HubView,
	hasViewParams,
	type QueryInput,
	viewFromQuery,
	viewToQuery,
} from "@hype/contracts/contracts-hub-view";

import type { ContractKind, ContractsHub } from "./types";

export const CONTRACTS_TABS = ["daily", "campaign", "bounties"] as const;
export type ContractsTab = (typeof CONTRACTS_TABS)[number];

/** Every tab of the page's tab bar, in its order. */
export const HEADER_TABS = [
	"daily",
	"campaign",
	"community",
	"team",
	"bounties",
] as const;
export type HeaderTab = (typeof HEADER_TABS)[number];

/** Where each tab lives. Bare /contracts opens Daily (or the saved tab). */
export const TAB_HREF = {
	bounties: "/contracts/bounties",
	campaign: "/contracts/campaign",
	community: "/contracts/community",
	daily: "/contracts/daily",
	team: "/contracts/team",
} as const satisfies Record<HeaderTab, string>;

/**
 * The old public daily pool (`?view=pool`). The pool is staff only now
 * (#1268, /admin/progression/daily-pool); its links open Daily contracts.
 */
export function isPoolView(params: QueryInput): boolean {
	const raw =
		params instanceof URLSearchParams ? params.get("view") : params.view;
	return (Array.isArray(raw) ? raw[0] : raw) === "pool";
}

/**
 * The tabs' names, short because the page is already called Contracts; the
 * sidebar and the phone menu use the same ones (config/nav-groups.ts, #1329).
 */
export const TAB_TITLE: Record<HeaderTab, string> = {
	bounties: "Market",
	campaign: "Campaign",
	community: "Community",
	daily: "Daily",
	team: "Team",
};

/** The one plain line under the tab bar: what the tab is, for a new player. */
export const TAB_LINE: Record<HeaderTab, string> = {
	bounties:
		"Take a contract from the Contract market, finish it in time, get paid.",
	campaign: "Long-running sets that count on their own.",
	community:
		"One goal for everyone on our servers, new every week. Help and get paid.",
	daily: "Drops while you play. Finish them for credits and XP.",
	team: "Team Contracts start on a server during the match. Help your team win one and get paid.",
};

/** The contract kinds each tab shows (the API's enum values). */
export const TAB_KINDS = {
	bounties: ["job", "side", "class"],
	campaign: ["challenge"],
	daily: ["quest"],
} as const satisfies Record<ContractsTab, readonly ContractKind[]>;

const inTab = (tab: ContractsTab, kind: ContractKind): boolean =>
	(TAB_KINDS[tab] as readonly ContractKind[]).includes(kind);

/** The tab a filter belongs on: the market when it only asks for its kinds. */
export function tabOfView(view: Pick<HubView, "kind"> | null | undefined) {
	const kinds = view?.kind ?? [];
	if (kinds.length > 0 && kinds.every((k) => inTab("bounties", k))) {
		return "bounties" as const;
	}
	if (kinds.length > 0 && kinds.every((k) => inTab("campaign", k))) {
		return "campaign" as const;
	}
	return "daily" as const;
}

/**
 * The view as the tab shows it: kinds of other tabs drop out, and every kind
 * of the tab picked reads as none picked (the shortest URL).
 */
export function scopeView(view: HubView, tab: ContractsTab): HubView {
	const kind = view.kind.filter((k) => inTab(tab, k));
	return {
		...view,
		kind: kind.length === TAB_KINDS[tab].length ? [] : kind,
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

/** The tab's page URL for a view; the default view is the bare tab. */
export function tabViewHref(tab: ContractsTab, view: HubView): string {
	const qs = viewToQuery(scopeView(view, tab));
	return qs ? `${TAB_HREF[tab]}?${qs}` : TAB_HREF[tab];
}

/**
 * The hub with only the tab's contracts. The API's own filter answer covers
 * every kind, so it is left out: the page works the view out on the tab's
 * list (the same shared code the API runs). "Progress from the game" is about
 * the tab's contracts too, not the newest of any kind (#1434); a tab whose
 * contracts have no such time (Daily) does not show it.
 */
export function scopeHub(hub: ContractsHub, tab: ContractsTab): ContractsHub {
	const contracts = hub.contracts.filter((c) => inTab(tab, c.kind));
	const times = contracts.flatMap((c) => c.lastProgressAt ?? []).sort();
	return {
		...hub,
		contracts,
		syncedAt: times.at(-1) ?? null,
		view: undefined,
	};
}

/**
 * Where an old `/contracts?...` link goes when next.config.ts did not send it
 * on (a mix of kinds, only a sort or a search): the tab of its kinds, with
 * the filter kept. The old public daily pool (`?view=pool`, #1268) is gone:
 * it opens the Daily contracts tab. Null when the link has no filter (the
 * saved tab opens).
 */
export function legacyContractsHref(params: QueryInput): string | null {
	if (isPoolView(params)) {
		return TAB_HREF.daily;
	}
	if (!hasViewParams(params)) {
		return null;
	}
	const view = viewFromQuery(params);
	return tabViewHref(tabOfView(view), view);
}
