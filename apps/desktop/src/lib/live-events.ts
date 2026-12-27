// What is live on titan.tf for the Home page (#892, #944): `live_events`
// (src-tauri/src/live_events.rs) reads the one feed the site's Play page
// reads too (GET /api/play/live). Each part is null while its event is not
// running, so its card hides; the row hides when all three are null. Pure, so
// the cards and the tests share the rules, which follow the site's
// (apps/web/src/components/servers/play/live-now-model.ts).
import type { CommunityOvertime } from "@hype/contracts/community-overtime";

import { formatNumber } from "./format";
import { bestServer } from "./home";
import { formatDateTime, timeLeft } from "./time";
import type { FavoriteServer, Server } from "./types";

export interface LiveLegend {
	/** Its picture (https), else null. */
	art: string | null;
	/** Its TF2 class ("pyro"), for the class picture when it has no art. */
	className: string | null;
	health: number;
	maxHealth: number;
	name: string;
	/** "IV" in "Legend IV". */
	numeral: string | null;
	/** The fight's phase when it has a name, e.g. "Armour". */
	phaseLabel: string | null;
}

/** The legend after the awake one and when it wakes. */
export interface LiveNext {
	name: string;
	numeral: string | null;
	wakesAt: string;
}

export interface LiveRaid {
	/** When it ends: the next raid starts at 00:01 UTC the day after. */
	endsAt: string | null;
	gamemode: string;
	/** Gems and XP on its servers, times this (the "2X" chip). */
	multiplier: number | null;
	/** Its servers that are up now, by the feed. */
	servers: number;
}

export interface LiveGoal {
	/** The top contributors' pictures, at most three. */
	avatars: string[];
	expiresAt: string | null;
	goal: number;
	name: string;
	/** The stages after the goal, while the week is in Overtime (#1970). */
	overtime?: CommunityOvertime | null;
	participants: number;
	percent: number;
	progress: number;
	/** What everyone who helps gets once the goal is met. */
	reward: string | null;
	/** That reward as the catalog item, for the item tile (#1113). */
	rewardItem?: LiveRewardItem | null;
	/** What the better places get on top when the week ends (#1406). */
	rewardTop?: string | null;
	/** The signed-in player's own points this week; null without any. */
	yourPoints?: number | null;
}

/** The goal's reward item, as `live_events` reads it from the feed. */
export interface LiveRewardItem {
	description: string | null;
	/** Its picture (https), else null. */
	image: string | null;
	name: string;
	/** "Legendary": the tile's colour. */
	quality: string | null;
}

/** A limited campaign, from a week before it opens until it closes (#1684). */
export interface LiveCampaign {
	endsAt: string;
	/** Its picture (https), else null. */
	image: string | null;
	name: string;
	/** In the future while it is only announced. */
	startsAt: string;
}

export interface LiveEvents {
	/** Its own card under the row; left out by a feed from before #1684. */
	campaign?: LiveCampaign | null;
	goal: LiveGoal | null;
	legend: LiveLegend | null;
	next: LiveNext | null;
	raid: LiveRaid | null;
}

export interface LiveCommands {
	live_events: { args: undefined; result: LiveEvents };
}

/** The site page each card opens. */
export const LIVE_PATHS = {
	campaign: "/contracts/campaign",
	goal: "/contracts/community",
	legend: "/return-of-the-legends",
	raid: "/servers",
} as const;

/** How many cards the row shows: 0 hides it. */
export function liveCount(events: LiveEvents | null | undefined): number {
	if (!events) {
		return 0;
	}
	return [events.legend, events.raid, events.goal].filter(Boolean).length;
}

/** The goal's share done, 0-100 to one decimal, as under its bar. */
export function goalShown(percent: number): number {
	const clamped = Math.min(100, Math.max(0, percent));
	return Math.round(clamped * 10) / 10;
}

/** "57 players", "1 server", as on the site (`countLabel`). */
export const countLabel = (count: number, one: string) =>
	`${formatNumber(count)} ${count === 1 ? one : `${one}s`}`;

/** Parts of a meta line, the missing ones left out, joined by a dot. */
export const metaLine = (parts: readonly (string | null)[]): string =>
	parts.filter((part): part is string => Boolean(part)).join(" · ");

/** "ends in 14 h 39 min", or null when the time is unknown or passed. */
export function endsLine(iso: string | null, now: number): string | null {
	const left = timeLeft(iso, now);
	return left ? `ends in ${left}` : null;
}

/**
 * "Starts in 6 d 3 h" (null once it is open) and "Ends in 9 d 3 h" for the
 * campaign's card; null when it is over, which hides the card.
 */
export function campaignTimes(
	campaign: LiveCampaign,
	now: number
): { ends: string; starts: string | null } | null {
	const ends = timeLeft(campaign.endsAt, now);
	const starts = timeLeft(campaign.startsAt, now);
	return ends
		? { ends: `Ends in ${ends}`, starts: starts ? `Starts in ${starts}` : null }
		: null;
}

/**
 * The exact time behind an "in" line, for its hover: "Ends Dec 21, 2026,
 * 8:01 AM SGT" in the player's zone (#960). Undefined when the line is left
 * out (passed or unknown).
 */
export function atTitle(
	words: string,
	iso: string | null,
	zone: string,
	now: number
): string | undefined {
	return iso && timeLeft(iso, now)
		? `${words} ${formatDateTime(iso, zone)}`
		: undefined;
}

/** "Next legend in 2 h 10 min", or null. */
export function nextLine(next: LiveNext | null, now: number): string | null {
	const left = next ? timeLeft(next.wakesAt, now) : null;
	return left ? `Next legend in ${left}` : null;
}

const isUp = (server: Server) => server.live && server.state !== null;

/** Robot servers, where legends spawn (titan-legends.sp: mvm_ maps). */
function isLegendServer(server: Server): boolean {
	return isUp(server) && (server.state?.map ?? "").startsWith("mvm_");
}

/**
 * The best server to fight the legend on, picked like the launcher's "Join
 * best server" (the most players with a free seat, a favourite winning a
 * tie). Null hides Join.
 */
export function legendJoinServer(
	servers: readonly Server[],
	favorites: readonly FavoriteServer[],
	plus: boolean
): Server | null {
	return bestServer(servers.filter(isLegendServer), favorites, plus);
}

/** The servers that are up and running today's daily raid. */
export const raidServers = (servers: readonly Server[]): Server[] =>
	servers.filter((server) => isUp(server) && Boolean(server.dailyRaid));

/**
 * "2X gems and XP on 5 servers · ends in 14 h 39 min": the raid's servers
 * that are up when the launcher knows them, else the feed's count; the
 * missing parts left out.
 */
export function raidMeta(
	raid: LiveRaid,
	upServers: number,
	now: number
): string {
	const servers = upServers > 0 ? upServers : raid.servers;
	const bonus = raid.multiplier ? `${raid.multiplier}X gems and XP` : null;
	const on = servers > 0 ? countLabel(servers, "server") : null;
	let first: string | null = bonus;
	if (bonus && on) {
		first = `${bonus} on ${on}`;
	} else if (on) {
		first = `On ${on}`;
	}
	return metaLine([first, endsLine(raid.endsAt, now)]);
}
