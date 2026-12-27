/**
 * Mission Maker missions sent in for the game servers (titantf/titan#1490):
 * a player sends a saved mission, the server checks and freezes it, and staff
 * approve it into the mission pools, ask for changes or decline it.
 *
 * A sent mission is a Workshop submission of type "Mission" (./workshop): its
 * `id` is the Workshop id, its page is `workshopMissionHref(id)` and `result`
 * is its status. A saved mission has one submission, whatever its version.
 *
 * No zod, so the Mission Maker and the staff page can read the limits; the
 * request and response schemas are in ./mission-submissions-schemas.
 *
 * Routes of the player, under `missionSubmissionPath(slug)`:
 *   GET    /             its submission, and what the checks say about it now
 *   POST   /             send it in, or a new version of it
 *   DELETE /             take it back while it waits or needs changes
 * Routes of staff, under `MISSION_SUBMISSIONS_ADMIN_PATH`:
 *   GET    /             the list by result (mod)
 *   GET    /:id          one submission with its file (mod)
 *   POST   /:id/approve  save it to mission pools (admin)
 *   POST   /:id/test     save it to the pool of one server (admin)
 *   POST   /:id/changes  ask the maker for changes (mod)
 *   POST   /:id/decline  turn it down (mod)
 */
import type { MissionTier } from "./staff-map-pools";
import type { MissionTarget, MissionWarning } from "./staff-mission-pools";

/** The player's route for one of their saved missions. */
export const missionSubmissionPath = (slug: string): string =>
	`/api/tf2/creations/missions/${encodeURIComponent(slug)}/submission`;

export const MISSION_SUBMISSIONS_ADMIN_PATH =
	"/api/servers/admin/mission-submissions";

/** The staff page (the Discord card links to it). */
export const MISSION_REVIEW_HREF = "/admin/mission-submissions";

/** The mission in the Mission Maker (notifications link to it). */
export const missionMakerHref = (slug: string): string =>
	`/studio/missions?m=${encodeURIComponent(slug)}`;

/** The Workshop page of a sent mission. */
export const workshopMissionHref = (id: string): string => `/workshop/${id}`;

/**
 * Where a sent mission stands: the words of `ReviewResult` (./workshop), in the
 * order staff read them. `closed_mod` is "declined", `closed` is "taken back by
 * its maker". All but `pending` can be sent in again.
 */
export const MISSION_SUBMISSION_RESULTS = [
	"pending",
	"changes",
	"accepted",
	"closed_mod",
	"closed",
] as const;
export type MissionSubmissionResult =
	(typeof MISSION_SUBMISSION_RESULTS)[number];

/** What the maker writes, with the limits of the Workshop form. */
export const MISSION_ENTRY_LIMITS = {
	description: 20_000,
	note: 2000,
	screenshotDescription: 300,
	screenshots: 20,
	screenshotTitle: 100,
	tag: 64,
	tags: 20,
	title: 200,
	url: 2048,
} as const;

/** What staff write to the maker when they ask for changes or decline. */
export const MISSION_REASON_MIN = 3;
export const MISSION_REASON_MAX = 500;
/** Missions one player may have in review: waiting or asked for changes. */
export const MISSION_SUBMISSIONS_OPEN_MAX = 10;
/** Sends (first ones and new versions) of one player in an hour. */
export const MISSION_SUBMISSIONS_PER_HOUR = 20;
/** Rows per page of the staff list. */
export const MISSION_SUBMISSIONS_PAGE_SIZE = 20;
/** Places one approval can save the mission to. */
export const MISSION_APPROVE_TARGETS_MAX = 50;

export const MISSION_SUBMISSION_ERROR_CODES = {
	alreadyDecided: "ALREADY_DECIDED",
	alreadyWaiting: "ALREADY_WAITING",
	changed: "SUBMISSION_CHANGED",
	nameTaken: "MISSION_NAME_TAKEN",
	needsFixes: "MISSION_NEEDS_FIXES",
	ownMission: "OWN_SUBMISSION",
	playsElsewhere: "MISSION_PLAYS_ELSEWHERE",
	tooManyOpen: "TOO_MANY_OPEN",
} as const;

/** One finding of the server's checks, in words for the maker. */
export interface MissionCheck {
	level: "error" | "warning";
	message: string;
}

/** `details` of a 422 MISSION_NEEDS_FIXES answer. */
export interface MissionNeedsFixes {
	checks: MissionCheck[];
}

export interface MissionScreenshot {
	description: string;
	title: string;
	/** An http(s) address. */
	url: string;
}

/** What the maker fills in; all of it is on the Workshop page. */
export interface MissionEntry {
	/** Players may open a copy of the mission in the Mission Maker. */
	allowCopy: boolean;
	/** Markdown. */
	description: string;
	screenshots: MissionScreenshot[];
	tags: string[];
	/** An http(s) address, or "" for none. */
	thumbnail: string;
	/** How hard the maker thinks it is; staff set it when they approve. */
	tier: MissionTier;
	title: string;
}

/** POST of the player's route. A new version sends all of it again. */
export interface MissionSubmitBody extends MissionEntry {
	/** What is new in this version, for the change log. */
	note?: string;
}

/** One submission as its maker sees it. */
export interface MissionSubmission {
	allowCopy: boolean;
	/** The version staff approved last; null when none was. */
	approvedVersion: number | null;
	/** Warnings only: a mission with an error is never stored. */
	checks: MissionCheck[];
	decidedAt: string | null;
	/** The Workshop id. */
	id: string;
	map: string;
	/** The popfile without `.pop`. */
	missionName: string;
	/** The mission's name as the maker wrote it. */
	name: string;
	needsRafmod: boolean;
	/** What staff wrote, for `changes` and `closed_mod`. */
	reason: string | null;
	result: MissionSubmissionResult;
	submittedAt: string;
	/** "" for none. */
	thumbnail: string;
	tier: MissionTier;
	/** Its title in the Workshop. */
	title: string;
	/** 1, and one more each time it is sent in again. */
	version: number;
	waves: number;
}

/** GET of the player's route. */
export interface MissionSubmissionState {
	/**
	 * What the checks say about the saved mission as it is now: with an error in
	 * it, sending it in answers 422 MISSION_NEEDS_FIXES.
	 */
	checks: MissionCheck[];
	/** What the maker filled in last, to start a new version from. */
	entry: MissionEntry | null;
	/** Null when the mission was never sent in. */
	submission: MissionSubmission | null;
}

export interface MissionPerson {
	avatar: string;
	id: string;
	name: string;
	steamId: string;
}

/** One row of the staff list. */
export interface MissionSubmissionRow extends MissionSubmission {
	decidedBy: MissionPerson | null;
	maker: MissionPerson;
	/** Of the saved mission in the Mission Maker. */
	slug: string;
	/** Servers whose pool staff saved it to for a test. */
	tests: { at: string; serverId: string }[];
}

export interface MissionSubmissionPage {
	items: MissionSubmissionRow[];
	nextCursor: string | null;
	/** Waiting for a decision, whatever the filters. */
	pending: number;
}

export interface MissionSubmissionServer {
	/** The map is in its map pool; null when it has no pool to tell from. */
	hasMap: boolean | null;
	id: string;
	name: string;
	/** Why it would not play right there: no map, no nav file, no rafmod. */
	warnings: MissionWarning[];
}

export interface MissionWaveSummary {
	credits: number;
	robots: number;
	tanks: number;
}

export interface MissionSubmissionDetail extends MissionSubmissionRow {
	/** titan knows the map: in the map library, or with missions of its own. */
	mapKnown: boolean;
	/** The file as titan wrote it from the saved mission. */
	popfile: string;
	servers: MissionSubmissionServer[];
	/** The open staff vote that accepts or declines it. */
	staffReviewId: string | null;
	waveList: MissionWaveSummary[];
}

export interface MissionApproveBody {
	targets: MissionTarget[];
	tier: MissionTier;
	/** The version staff looked at. */
	version: number;
}

export interface MissionTestBody {
	serverId: string;
	/** The maker's difficulty when left out. */
	tier?: MissionTier;
	version: number;
}

/** Body of "ask for changes". */
export interface MissionReasonBody {
	reason: string;
	version: number;
}

/** Answer of a test. */
export interface MissionPoolDecision {
	/** Targets whose pool now has it on. */
	added: MissionTarget[];
	/** Targets whose pool had it on before. */
	alreadyThere: MissionTarget[];
	submission: MissionSubmissionDetail;
}
