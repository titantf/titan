/**
 * Rules of profile insights (#924) both sides share: where a view came from,
 * how a link of a bio is written down, and the sentence over the numbers.
 */
import { fullNumber } from "./number-format";
import {
	PROFILE_INSIGHT_DAYS,
	PROFILE_VIEW_SOURCES,
	type ProfileInsights,
	type ProfileViewSource,
} from "./profile-insights";

/** `?from=` on a link to the site says who sent the player here. */
export const VIEW_FROM_PARAM = "from";

const PLACES: readonly [RegExp, ProfileViewSource][] = [
	[/^\/$/u, "feed"],
	[/^\/activity(?:\/|$)/u, "feed"],
	[/^\/(?:u|profiles)\//u, "profile"],
	[/^\/search(?:\/|$)/u, "search"],
	[/^\/guilds(?:\/|$)/u, "guild"],
];
const DISCORD_HOST = /(?:^|\.)discord(?:app)?\.com$/u;

/** The source a page of the site stands for. */
export const placeOf = (path: string): ProfileViewSource =>
	PLACES.find(([page]) => page.test(path))?.[1] ?? "other";

const isSource = (value: string | null): value is ProfileViewSource =>
	(PROFILE_VIEW_SOURCES as readonly (string | null)[]).includes(value);

/** How a visit to the site started. */
export interface VisitStart {
	/** `?from=` of the first page. */
	from: string | null;
	/** Host of the page that linked here; null: none, or the site itself. */
	referrer: string | null;
}

/**
 * Where a view came from. `path` is the page of the site it was opened from,
 * null on the first page of a visit: then the way into the site counts. The
 * launcher's and the game's own browser count as such.
 */
export function viewSource(view: {
	path: string | null;
	shell: "game" | "launcher" | null;
	start: VisitStart;
}): ProfileViewSource {
	if (view.shell) {
		return view.shell;
	}
	if (view.path !== null) {
		return placeOf(view.path);
	}
	if (isSource(view.start.from)) {
		return view.start.from;
	}
	if (view.start.referrer === null) {
		return "other";
	}
	return DISCORD_HOST.test(view.start.referrer) ? "discord" : "outside";
}

const SCHEME = /^[a-z][a-z\d+.-]*:/iu;
const LAST_SLASH = /\/$/u;
/** Longest link address that is counted. */
const LINK_MAX = 200;

/** A web address without "https://" and the last slash; null for others. */
export function bareLink(address: string): string | null {
	try {
		const url = new URL(
			SCHEME.test(address) ? address : `https://${address.trim()}`
		);
		if (url.protocol !== "https:" && url.protocol !== "http:") {
			return null;
		}
		return `${url.host}${url.pathname}${url.search}`
			.replace(LAST_SLASH, "")
			.slice(0, LINK_MAX);
	} catch {
		return null;
	}
}

const percent = (value: number, before: number) =>
	Math.round((Math.abs(value - before) / before) * 100);

function audienceOf({ followers, others }: ProfileInsights["viewers"]): string {
	if (followers === others) {
		return "";
	}
	return followers > others
		? ", mostly from followers"
		: ", mostly from people who don't follow";
}

/** One plain sentence over the overview: views against the days before. */
export function insightSummary(
	data: Pick<ProfileInsights, "range" | "totals" | "viewers">
): string {
	const { previous, value } = data.totals.views;
	const views = `${fullNumber(value)} ${value === 1 ? "view" : "views"}`;
	if (data.range === "all") {
		return value === 0
			? "No views yet."
			: `${views} so far${audienceOf(data.viewers)}.`;
	}
	const days = PROFILE_INSIGHT_DAYS[data.range];
	if (value === 0) {
		return `No views in the last ${days} days.`;
	}
	const audience = audienceOf(data.viewers);
	if (previous === null) {
		return `${views} in the last ${days} days${audience}.`;
	}
	if (previous === 0) {
		return `${views} in the last ${days} days, after none in the ${days} days before${audience}.`;
	}
	const change = percent(value, previous);
	if (change === 0) {
		return `Views are level with the ${days} days before${audience}.`;
	}
	const direction = value > previous ? "up" : "down";
	return `Views are ${direction} ${change}% on the ${days} days before${audience}.`;
}
