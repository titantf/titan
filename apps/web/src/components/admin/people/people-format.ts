/** Small pure helpers of the People managers (players, team, subscribers). */

const DAY_MS = 86_400_000;

type DateInput = string | number | Date | null | undefined;

/** Whole days from `now` until `date`, rounded up; 0 when it has passed. */
export function daysUntil(date: DateInput, now: number = Date.now()): number {
	if (!date) {
		return 0;
	}
	const left = new Date(date).getTime() - now;
	return Number.isFinite(left) && left > 0 ? Math.ceil(left / DAY_MS) : 0;
}

/** Before Steam existed: a stored 0 or a missing date read as 1 Jan 1970. */
const FIRST_REAL_JOIN = Date.UTC(2003, 0, 1);

/**
 * The join date to show: the first of `dates` that is a real date (the
 * profile join, then the account creation). Null when none is, so the
 * page says "Unknown" instead of 1 Jan 1970.
 */
export function joinDate(...dates: DateInput[]): DateInput {
	for (const date of dates) {
		if (date && new Date(date).getTime() >= FIRST_REAL_JOIN) {
			return date;
		}
	}
	return null;
}

/** "1 day" / "12 days". */
export const dayCount = (days: number): string =>
	`${days} ${days === 1 ? "day" : "days"}`;

/** Titan Plus of one player as the staff console words it. */
export type PlusState =
	| { kind: "none" }
	| { kind: "ended"; until: string }
	| { kind: "active"; daysLeft: number; until: string }
	| { kind: "lifetime" }
	/** Staff member: the time comes with the role, they are not a subscriber. */
	| { kind: "staff" };

export function plusState(
	player: {
		plusLifetime?: boolean;
		plusStaffPerk?: boolean;
		plusUntil?: string | null;
	},
	now: number = Date.now()
): PlusState {
	const until = player.plusUntil ?? null;
	if (!until) {
		return { kind: "none" };
	}
	const end = new Date(until).getTime();
	if (!(Number.isFinite(end) && end > now)) {
		return { kind: "ended", until };
	}
	if (player.plusStaffPerk) {
		return { kind: "staff" };
	}
	if (player.plusLifetime) {
		return { kind: "lifetime" };
	}
	return { daysLeft: daysUntil(until, now), kind: "active", until };
}

/** A staff role that ends within this many days is flagged on the team page. */
export const ROLE_ENDING_DAYS = 14;

/** When a staff role ends: never, soon (flagged), later, or already. */
export type RoleEnd =
	| { kind: "permanent" }
	| { kind: "ended" }
	| { daysLeft: number; kind: "soon" | "later" };

export function roleEnd(
	expiresAt: string | null | undefined,
	now: number = Date.now()
): RoleEnd {
	if (!expiresAt) {
		return { kind: "permanent" };
	}
	const daysLeft = daysUntil(expiresAt, now);
	if (daysLeft === 0) {
		return { kind: "ended" };
	}
	return { daysLeft, kind: daysLeft <= ROLE_ENDING_DAYS ? "soon" : "later" };
}

/** ISO instant `days` from `now`, cut to the minute (quick choices of a date field). */
export function inDaysIso(days: number, now: number = Date.now()): string {
	const at = new Date(now + days * DAY_MS);
	at.setUTCSeconds(0, 0);
	return at.toISOString();
}
