// Admin XP rules (#1164), pure: what one action pays given what the staff
// member already earned that UTC day. The ledger writes live in ./ledger.ts.
//
// - Diminishing returns per source per UTC day: actions 1-10 full, 11-20
//   half, then a quarter (contracts/admin-xp.ts).
// - Server time pays at most ADMIN_XP_SERVER_TIME_DAILY_CAP a day, in full.
// - Hard cap of ADMIN_XP_DAILY_CAP a day across all sources.
// - Only the first action on the same target within 24 h pays.
import {
	ADMIN_XP_BASE,
	ADMIN_XP_DAILY_CAP,
	ADMIN_XP_SERVER_TIME_DAILY_CAP,
	type AdminXpSource,
	adminXpAfterDiminishing,
} from "@hype/contracts/admin-xp";

const DAY_MS = 86_400_000;

/** Start of the UTC day `at` falls in. */
export const utcDayStart = (at: Date): Date =>
	new Date(Math.floor(at.getTime() / DAY_MS) * DAY_MS);

/** Why an action paid less than its base (or nothing). */
export type AdminXpCut =
	"full" | "diminished" | "same_target" | "source_cap" | "daily_cap";

export interface AdminXpDay {
	/** An earlier grant on the same target in the last 24 h. */
	sameTarget: boolean;
	/** Grants of this source earlier that UTC day (paid or not). */
	sourceCount: number;
	/** XP this source paid that UTC day. */
	sourceXp: number;
	/** XP every source paid that UTC day. */
	totalXp: number;
}

/** What one action pays and why. */
export function adminXpPay(
	source: AdminXpSource,
	day: AdminXpDay
): { cut: AdminXpCut; xp: number } {
	if (day.sameTarget) {
		return { cut: "same_target", xp: 0 };
	}
	const base = ADMIN_XP_BASE[source];
	let xp =
		source === "server_time"
			? base
			: adminXpAfterDiminishing(base, day.sourceCount + 1);
	let cut: AdminXpCut = xp < base ? "diminished" : "full";
	if (source === "server_time") {
		const left = Math.max(0, ADMIN_XP_SERVER_TIME_DAILY_CAP - day.sourceXp);
		if (left < xp) {
			xp = left;
			cut = "source_cap";
		}
	}
	const left = Math.max(0, ADMIN_XP_DAILY_CAP - day.totalXp);
	if (left < xp) {
		xp = left;
		cut = "daily_cap";
	}
	return { cut, xp };
}

const CUT_NOTES: Record<AdminXpCut, string> = {
	daily_cap: " (daily cap reached)",
	diminished: " (diminishing returns)",
	full: "",
	same_target: " (same target within 24 h)",
	source_cap: " (daily server time cap reached)",
};

export const cutNote = (cut: AdminXpCut): string => CUT_NOTES[cut];
