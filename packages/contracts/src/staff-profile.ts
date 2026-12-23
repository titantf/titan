// The Staff view of a staff member's profile (#1333): their Team level, 30-day
// numbers, Team XP by week and by source, recent staff actions and time on
// servers. Only staff (and the person) see it: GET /api/admin/staff-profile
// (apps/server/src/routes/admin/staff-profile.ts) and the profile's
// `?view=staff` (web components/staff-profile).
import type {
	AdminXpSource,
	AdminXpSourceTotal,
	AdminXpSummary,
} from "./admin-xp";

/** XP sources that are not staff actions: time on servers and days on Discord. */
export const STAFF_PASSIVE_SOURCES = [
	"server_time",
	"discord_activity",
] as const satisfies readonly AdminXpSource[];

/** The filter chips of "Recent actions", in order. */
export const STAFF_ACTION_FILTERS = [
	"all",
	"bans",
	"kicks",
	"mutes",
	"appeals",
	"tickets",
	"events",
	"server_issues",
] as const;
export type StaffActionFilter = (typeof STAFF_ACTION_FILTERS)[number];

export const STAFF_ACTION_FILTER_LABELS: Record<StaffActionFilter, string> = {
	all: "All",
	appeals: "Appeals",
	bans: "Bans",
	events: "Events",
	kicks: "Kicks",
	mutes: "Mutes",
	server_issues: "Server issues",
	tickets: "Tickets",
};

/** The ledger sources each chip shows ("all": every action source). */
export const STAFF_ACTION_FILTER_SOURCES: Record<
	Exclude<StaffActionFilter, "all">,
	readonly AdminXpSource[]
> = {
	appeals: ["appeal"],
	bans: ["ban"],
	events: ["event"],
	kicks: ["kick"],
	mutes: ["mute", "gag"],
	server_issues: ["server_issue"],
	tickets: ["report"],
};

/** Rows per page of "Recent actions". */
export const STAFF_PAGE_SIZE = 20;

/**
 * The series of "Team XP by week", one theme chart colour each (#1333 colour
 * rules: tickets blue, bans red, playtime yellow, appeals green, events grey).
 * What is left is "other", in ink.
 */
export const STAFF_XP_SERIES = [
	"tickets",
	"bans",
	"time",
	"appeals",
	"events",
	"other",
] as const;
export type StaffXpSeries = (typeof STAFF_XP_SERIES)[number];

export const STAFF_XP_SERIES_LABELS: Record<StaffXpSeries, string> = {
	appeals: "Appeals",
	bans: "Bans",
	events: "Events hosted",
	other: "Other",
	tickets: "Tickets",
	time: "Time on servers",
};

/** The series a source's XP is drawn in. */
export function staffXpSeriesOf(source: AdminXpSource): StaffXpSeries {
	switch (source) {
		case "report":
			return "tickets";
		case "ban":
			return "bans";
		case "server_time":
			return "time";
		case "appeal":
			return "appeals";
		case "event":
			return "events";
		default:
			return "other";
	}
}

/** A number for the last 30 days and the 30 days before. */
export interface StaffPeriodCount {
	previous: number;
	value: number;
}

export interface StaffXpWeek {
	/** Monday of the week (in the `timezone` asked for, else UTC), "YYYY-MM-DD". */
	week: string;
	xp: Record<StaffXpSeries, number>;
}

export interface StaffServerHoursDay {
	/** "YYYY-MM-DD" (UTC). */
	day: string;
	hours: number;
}

export interface StaffTopServer {
	hours: number;
	name: string;
}

export const STAFF_FOLLOWUP_STATES = ["asked", "written", "reviewed"] as const;
export type StaffFollowupState = (typeof STAFF_FOLLOWUP_STATES)[number];

export interface StaffFollowupRow {
	createdAt: string;
	explanation: string;
	id: string;
	message: string;
	state: StaffFollowupState;
	/** Stored status: required, submitted, rejected or not_accepted. */
	status: string;
	where: string;
}

/** Root only: the follow ups asked of this staff member. */
export interface StaffFollowups {
	counts: Record<StaffFollowupState, number>;
	rows: StaffFollowupRow[];
}

/** GET /api/admin/staff-profile/:userId */
export interface StaffProfileView {
	counts: {
		actions: StaffPeriodCount;
		appeals: StaffPeriodCount;
		serverHours: StaffPeriodCount;
		tickets: StaffPeriodCount;
	};
	/** Root viewers only; absent for everyone else. */
	followups?: StaffFollowups;
	/** Last staff action in the Team XP ledger, null when none. */
	lastActionAt: string | null;
	/** "mod", "admin" or "root". */
	role: string;
	/** Hours on game servers per day, the last 30 days, oldest first. */
	serverHoursDaily: StaffServerHoursDay[];
	/** All-time XP per source (the Team levels member view). */
	sources: AdminXpSourceTotal[];
	/** First sign of staff work: the staff grant or the first staff log. */
	staffSince: string | null;
	summary: AdminXpSummary;
	/** The 5 servers with the most hours in the last 30 days. */
	topServers: StaffTopServer[];
	/** Team XP per week by series, the last 12 weeks, oldest first. */
	weekly: StaffXpWeek[];
}

/** Who an action was on. */
export interface StaffActionTarget {
	avatar: string;
	name: string;
	steamId: string | null;
	userId: string | null;
}

export interface StaffActionRow {
	createdAt: string;
	/** The page the action leads to (a ticket, the player's staff page). */
	href: string | null;
	id: string;
	reason: string;
	/** True when the XP was taken back later (an overturned ban …). */
	revoked: boolean;
	source: AdminXpSource;
	target: StaffActionTarget | null;
	/** "Website" or the game server's name. */
	where: string;
}

/** GET /api/admin/staff-profile/:userId/actions?type=&cursor= */
export interface StaffActionPage {
	items: StaffActionRow[];
	nextCursor: string | null;
}
