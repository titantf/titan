// The positions of the staff applications, their words and limits, without zod
// for client bundles (`@hype/contracts/staff-applications` re-exports them next
// to its schemas).

/**
 * Positions a player can apply for. Admin is open to current moderators only;
 * Hero (legacy apply.php) is a community title, not a staff role, open to any
 * player who is not staff. Card designer (#897) draws a Series 7 card: open
 * to any signed-in player, staff included, until its deadline
 * (`cardDesignerApplicationsOpen`, ./card-designers.ts).
 */
export const STAFF_POSITIONS = [
	"moderator",
	"admin",
	"hero",
	"card-designer",
] as const;
export type StaffPosition = (typeof STAFF_POSITIONS)[number];

/** Display name of each position (ticket category "<title> Application"). */
export const STAFF_POSITION_TITLES: Record<StaffPosition, string> = {
	admin: "Admin",
	"card-designer": "Card designer",
	hero: "Hero",
	moderator: "Moderator",
};

export const isStaffPosition = (
	p: string | null | undefined
): p is StaffPosition => STAFF_POSITIONS.includes(p as StaffPosition);

/**
 * Positions with a public candidacy players can back (/apply/candidates).
 * A card designer is judged on their art, not by player support.
 */
export const CANDIDATE_POSITIONS = [
	"moderator",
	"admin",
	"hero",
] as const satisfies readonly StaffPosition[];

export const isCandidatePosition = (p: StaffPosition): boolean =>
	(CANDIDATE_POSITIONS as readonly StaffPosition[]).includes(p);

/** Ticket category of an application for `position`. */
export const applicationCategory = (position: StaffPosition) =>
	`${STAFF_POSITION_TITLES[position]} Application`;

/** Player support rules. Staff decide; support only informs the decision. */
export const SUPPORT_RULES = {
	/** Each player may back this many open candidates at once. */
	maxActiveSupports: 3,
	/** A supporter's Titan account must be at least this old. */
	minAccountDays: 30,
	/** A supporter needs at least this much time on titan servers. */
	minHours: 10,
	/** Players can back a candidate for this many days after they apply. */
	windowDays: 14,
} as const;

export const PITCH_MAX = 600;
export const SUPPORT_NOTE_MAX = 280;
export const CONCERN_MAX = 1000;
