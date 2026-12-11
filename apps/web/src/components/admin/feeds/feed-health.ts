// Pure rules of the admin "News feeds" page: a feed's health from its
// timestamps, the labels of its schedule, and the checks of the add form.
// No React; the clock comes in as `now`.
import type { AdminFeed, FeedDraft } from "./types";

const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

/** How often a feed can be checked, in minutes. 15 is the fastest. */
export const INTERVALS = [15, 30, 60, 180, 360] as const;
export const DEFAULT_INTERVAL = 30;
export const CAP_MIN = 1;
export const CAP_MAX = 24;
export const DEFAULT_CAP = 6;
export const NAME_MIN = 3;
export const NAME_MAX = 40;

/** This many failed checks in a row and the feed counts as failing. */
export const FAILING_AFTER = 3;
/** No check for this many intervals: the fetch job itself is late. */
export const LATE_FACTOR = 3;
/** Nothing new for this long: the source may have moved or ended. */
export const QUIET_DAYS = 14;

export type FeedHealthState =
	| "failing"
	| "late"
	| "ok"
	| "paused"
	| "quiet"
	| "retrying"
	| "waiting";

export interface FeedHealth {
	/** One plain sentence: what is wrong, or when the next check is. */
	detail: string;
	label: string;
	state: FeedHealthState;
	/** "bad" needs staff, "warn" is worth a look, "off" is not running. */
	tone: "bad" | "off" | "ok" | "warn";
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "45 minutes", "2 hours", "3 days": a rough length of time, rounded down. */
export function durationLabel(ms: number): string {
	if (ms < MINUTE_MS) {
		return "less than a minute";
	}
	if (ms < HOUR_MS) {
		return plural(Math.floor(ms / MINUTE_MS), "minute");
	}
	if (ms < 2 * DAY_MS) {
		return plural(Math.floor(ms / HOUR_MS), "hour");
	}
	return plural(Math.floor(ms / DAY_MS), "day");
}

/** "Every 15 minutes", "Every hour", "Every 3 hours". */
export function intervalLabel(minutes: number): string {
	if (minutes < 60) {
		return `Every ${minutes} minutes`;
	}
	const hours = minutes / 60;
	return hours === 1 ? "Every hour" : `Every ${hours} hours`;
}

type FeedTimes = Pick<
	AdminFeed,
	| "createdAt"
	| "failures"
	| "intervalMinutes"
	| "lastError"
	| "lastFetchedAt"
	| "lastNewItemAt"
	| "paused"
>;

const time = (iso: string | null): number | null =>
	iso ? new Date(iso).getTime() : null;

/**
 * A feed's health, worst first: paused, never checked, the job is late, the
 * source fails, the source is quiet, healthy.
 */
export function feedHealth(feed: FeedTimes, now: number): FeedHealth {
	const interval = feed.intervalMinutes * MINUTE_MS;
	const fetched = time(feed.lastFetchedAt);
	if (feed.paused) {
		return {
			detail: "Not checked while paused. Old posts stay.",
			label: "Paused",
			state: "paused",
			tone: "off",
		};
	}
	if (fetched === null) {
		return {
			detail: "The first check is due.",
			label: "Waiting",
			state: "waiting",
			tone: "off",
		};
	}
	if (now - fetched > LATE_FACTOR * interval) {
		return {
			detail: `No check for ${durationLabel(now - fetched)}. One is due ${intervalLabel(feed.intervalMinutes).toLowerCase()}.`,
			label: "Overdue",
			state: "late",
			tone: "bad",
		};
	}
	if (feed.failures > 0) {
		const failing = feed.failures >= FAILING_AFTER;
		const why = feed.lastError ?? "No reason was recorded.";
		return {
			detail: failing
				? `${feed.failures} checks in a row failed. ${why}`
				: `The last check failed. ${why}`,
			label: failing ? "Failing" : "Retrying",
			state: failing ? "failing" : "retrying",
			tone: failing ? "bad" : "warn",
		};
	}
	const lastNew =
		time(feed.lastNewItemAt) ?? new Date(feed.createdAt).getTime();
	if (now - lastNew > QUIET_DAYS * DAY_MS) {
		return {
			detail: `Nothing new for ${durationLabel(now - lastNew)}. The source may have moved or ended.`,
			label: "Quiet",
			state: "quiet",
			tone: "warn",
		};
	}
	const next = fetched + interval - now;
	return {
		detail:
			next > MINUTE_MS
				? `Next check in ${durationLabel(next)}.`
				: "Next check is due now.",
		label: "Healthy",
		state: "ok",
		tone: "ok",
	};
}

/** Feeds that staff should look at. */
export const needsAttention = (feed: FeedTimes, now: number): boolean => {
	const { tone } = feedHealth(feed, now);
	return tone === "bad" || tone === "warn";
};

/** Hosts a feed may not point at: the site would be reading itself. */
export const OWN_HOSTS: readonly string[] = [
	"titan.tf",
	"www.titan.tf",
	"media.titan.tf",
];

const IP_V4 = /^\d{1,3}(?:\.\d{1,3}){3}$/u;
const TRAILING_SLASH = /\/+$/u;

/** Two addresses that mean the same feed (case of host, trailing slash). */
export function sameFeedUrl(a: string, b: string): boolean {
	const norm = (url: string) => {
		try {
			const u = new URL(url.trim());
			return `${u.host.toLowerCase()}${u.pathname.replace(TRAILING_SLASH, "")}${u.search}`;
		} catch {
			return url.trim();
		}
	};
	return norm(a) === norm(b);
}

/**
 * Why this address cannot be a feed, or null. A first check only, for a fast
 * answer in the form: the server decides again after it has resolved the
 * name, and refuses private addresses and redirects to them.
 */
export function feedUrlError(
	url: string,
	others: readonly { name: string; url: string }[] = [],
	ownHosts: readonly string[] = OWN_HOSTS
): string | null {
	let parsed: URL;
	try {
		parsed = new URL(url.trim());
	} catch {
		return "Enter a full address (https://…).";
	}
	if (parsed.protocol !== "https:") {
		return "Use an https:// address.";
	}
	const host = parsed.hostname.toLowerCase();
	if (parsed.username || parsed.password) {
		return "Leave the user name and password out of the address.";
	}
	if (
		host === "localhost" ||
		host.endsWith(".local") ||
		host.endsWith(".internal") ||
		host.startsWith("[") ||
		IP_V4.test(host) ||
		!host.includes(".")
	) {
		return "Use a public web address, not an IP address or a local name.";
	}
	if (ownHosts.includes(host)) {
		return "This is the site's own feed. Its posts are already here.";
	}
	const twin = others.find((other) => sameFeedUrl(other.url, url));
	return twin ? `This feed is already added as ${twin.name}.` : null;
}

export type DraftErrors = Partial<Record<keyof FeedDraft, string>>;

/** Every problem of the form, by field. Empty when it can be saved. */
export function draftErrors(
	draft: FeedDraft,
	others: readonly { name: string; url: string }[] = []
): DraftErrors {
	const errors: DraftErrors = {};
	const url = feedUrlError(draft.url, others);
	if (url) {
		errors.url = url;
	}
	const name = draft.name.trim();
	if (name.length < NAME_MIN || name.length > NAME_MAX) {
		errors.name = `Use ${NAME_MIN} to ${NAME_MAX} characters.`;
	} else if (
		others.some((other) => other.name.toLowerCase() === name.toLowerCase())
	) {
		errors.name = "Another feed has this name.";
	}
	if (!(INTERVALS as readonly number[]).includes(draft.intervalMinutes)) {
		errors.intervalMinutes = "Pick one of the listed times.";
	}
	if (
		!Number.isInteger(draft.dailyCap) ||
		draft.dailyCap < CAP_MIN ||
		draft.dailyCap > CAP_MAX
	) {
		errors.dailyCap = `Enter a whole number from ${CAP_MIN} to ${CAP_MAX}.`;
	}
	return errors;
}

/** The form's values for a feed that exists. */
export const draftOf = (feed: AdminFeed): FeedDraft => ({
	dailyCap: feed.dailyCap,
	intervalMinutes: feed.intervalMinutes,
	name: feed.bot.name,
	picture: feed.bot.picture,
	url: feed.url,
});

/**
 * What an edit changed, as the audit log line: "Daily cap 6 to 3. Every 30
 * minutes to every hour." Empty when nothing changed.
 */
export function describeChanges(before: FeedDraft, after: FeedDraft): string {
	const parts: string[] = [];
	if (before.name.trim() !== after.name.trim()) {
		parts.push(`Name "${before.name.trim()}" to "${after.name.trim()}".`);
	}
	if (!sameFeedUrl(before.url, after.url)) {
		parts.push(`Address ${before.url.trim()} to ${after.url.trim()}.`);
	}
	if (before.picture !== after.picture) {
		parts.push(after.picture ? "New picture." : "Picture removed.");
	}
	if (before.intervalMinutes !== after.intervalMinutes) {
		parts.push(
			`${intervalLabel(before.intervalMinutes)} to ${intervalLabel(after.intervalMinutes).toLowerCase()}.`
		);
	}
	if (before.dailyCap !== after.dailyCap) {
		parts.push(`Daily cap ${before.dailyCap} to ${after.dailyCap}.`);
	}
	return parts.join(" ");
}

const TONE_RANK: Record<FeedHealth["tone"], number> = {
	bad: 0,
	off: 3,
	ok: 2,
	warn: 1,
};

/** Feeds that need staff first, then the healthy ones, paused last. */
export function sortByHealth<T extends FeedTimes>(
	feeds: readonly T[],
	now: number
): T[] {
	const rank = (feed: T) => TONE_RANK[feedHealth(feed, now).tone];
	// toSorted is stable: feeds of one rank keep the order they came in.
	return feeds.toSorted((a, b) => rank(a) - rank(b));
}
