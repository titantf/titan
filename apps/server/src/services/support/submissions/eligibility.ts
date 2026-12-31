// Eligibility for staff applications (#500). Reads the applicant's real
// signals once (playtime, days played, lifetime level, account age, linked
// Discord, bans, and for staff their record), checks them against ELIGIBILITY_RULES and returns a
// checklist. The real submit calls `assertEligible`; staff previewing the form
// (#1360) may ask for the checklist "as" an eligible or ineligible player.

import { fullNumber } from "@hype/contracts/number-format";
import {
	STAFF_POSITIONS,
	type StaffPosition,
} from "@hype/contracts/staff-applications";
import {
	ELIGIBILITY_CHECKS,
	ELIGIBILITY_RULES,
	type Eligibility,
	type EligibilityCheck,
	type EligibilityCheckKey,
	type EligibilityRules,
	type ViewAs,
} from "@hype/contracts/staff-eligibility";
import {
	AccountModel,
	BanModel,
	ProfileModel,
	ServerConnectModel,
	ServerPlaytimeModel,
	UserModel,
} from "@hype/db";

import { joinDateOrNull } from "../../core/join-date";
import { calculateLevel } from "../../core/level";
import { SupportError } from "../errors";
import { type Actor, isStaffRole } from "../tickets";
import { type StaffRecord, staffRecord } from "./staff-record";

const DAY = 86_400_000;

/** Widest "days played" window any position asks about. */
export const ACTIVE_WINDOW = Math.max(
	1,
	...Object.values(ELIGIBILITY_RULES).map((r) => r.activeDays?.window ?? 0)
);

/** What the server knows about an account, before any rule is applied. */
export interface EligibilitySignals extends StaffRecord {
	accountDays: number;
	activeBan: boolean;
	/** Days with a join in the last ACTIVE_WINDOW days. */
	activeDays: number;
	/** Days since the latest ban that was not lifted early; null: never banned. */
	daysSinceBan: number | null;
	discord: boolean;
	hours: number;
	known: Eligibility["known"];
	level: number;
}

/** Steam's placeholder for accounts without an email (packages/auth). */
const PLACEHOLDER_EMAIL = /@steam\.invalid$/i;

const daysSince = (d: Date | null | undefined, now: number) =>
	d ? Math.max(0, Math.floor((now - d.getTime()) / DAY)) : 0;

/**
 * Titan 2 kept no join date for the players it took over from Titan 1, so an
 * imported profile (it has a `legacyId`) without one is older than June 2018.
 */
const FIRST_GENERATION_BEFORE = new Date("2018-06-01T00:00:00Z");

/** Full days since the player joined; 0 when there is no profile. */
export function accountAgeDays(
	profile: { joinedAt?: Date | null; legacyId?: unknown } | null,
	now: number
): number {
	const imported =
		profile?.legacyId !== undefined && profile?.legacyId !== null;
	return daysSince(
		joinDateOrNull(profile?.joinedAt) ??
			(imported ? FIRST_GENERATION_BEFORE : null),
		now
	);
}

/** Distinct UTC days with a join on a titan server, in the last `window` days. */
async function daysPlayed(steamId: string, window: number, now: number) {
	const [row] = await ServerConnectModel.aggregate<{ n: number }>([
		{
			$match: { createdAt: { $gte: new Date(now - window * DAY) }, steamId },
		},
		{
			$group: {
				_id: { $dateToString: { date: "$createdAt", format: "%Y-%m-%d" } },
			},
		},
		{ $count: "n" },
	]);
	return row?.n ?? 0;
}

/** Bans on the account; a lifted (revoked) ban no longer counts. */
async function banRecord(actor: Actor, now: number) {
	const or: Record<string, string>[] = [{ userId: actor.userId }];
	if (actor.steamId) {
		or.push({ steamId: actor.steamId });
	}
	const bans = await BanModel.find(
		{ $or: or, revokedAt: { $exists: false } },
		{ createdAt: 1, expiresAt: 1, permanent: 1 }
	)
		.sort({ createdAt: -1 })
		.limit(20)
		.lean();
	const activeBan = bans.some(
		(b) => b.permanent || (b.expiresAt ? b.expiresAt.getTime() > now : false)
	);
	const latest = bans[0]?.createdAt ?? null;
	return { activeBan, daysSinceBan: latest ? daysSince(latest, now) : null };
}

export async function loadSignals(
	actor: Actor,
	now = Date.now()
): Promise<EligibilitySignals> {
	const steamId = actor.steamId ?? null;
	const [profile, playtime, active, discord, bans, user, record] =
		await Promise.all([
			ProfileModel.findOne(
				{ userId: actor.userId },
				{ joinedAt: 1, legacyId: 1, name: 1, score: 1 }
			).lean<{
				joinedAt?: Date | null;
				legacyId?: unknown;
				name?: string | null;
				score?: number | null;
			}>(),
			steamId
				? ServerPlaytimeModel.findOne({ steamId }, { total: 1 }).lean()
				: null,
			steamId ? daysPlayed(steamId, ACTIVE_WINDOW, now) : 0,
			AccountModel.exists({ providerId: "discord", userId: actor.userId }),
			banRecord(actor, now),
			UserModel.findById(actor.userId, { email: 1 }).lean(),
			staffRecord(actor, now),
		]);
	const email = (user as { email?: string } | null)?.email ?? null;
	return {
		accountDays: accountAgeDays(profile, now),
		activeBan: bans.activeBan,
		activeDays: active,
		daysSinceBan: bans.daysSinceBan,
		discord: Boolean(discord),
		hours: Math.floor((playtime?.total ?? 0) / 3600),
		known: {
			email: email && !PLACEHOLDER_EMAIL.test(email) ? email : null,
			nickname: profile?.name || actor.name || null,
			steamProfile: steamId
				? `https://steamcommunity.com/profiles/${steamId}`
				: null,
		},
		level: calculateLevel(profile?.score ?? 0),
		...record,
	};
}

/* ------------------------------- view as ---------------------------------- */

/** Signals that pass every rule of `position` (staff preview, "eligible"). */
function eligibleSignals(
	rules: EligibilityRules,
	known: Eligibility["known"]
): EligibilitySignals {
	return {
		accountDays: rules.accountDays ?? 0,
		activeBan: false,
		activeDays: rules.activeDays?.days ?? 0,
		daysSinceBan: null,
		discord: true,
		hours: rules.hours ?? 0,
		known,
		level: rules.level ?? 1,
		staffCases: rules.staffCases?.cases ?? 0,
		staffDays: rules.moderatorDays ?? null,
	};
}

/**
 * A player a few weeks in (staff preview, "ineligible"): some progress on
 * every bar, so the preview shows how partial progress looks.
 */
function ineligibleSignals(known: Eligibility["known"]): EligibilitySignals {
	return {
		accountDays: 9,
		activeBan: true,
		activeDays: 2,
		daysSinceBan: 3,
		discord: false,
		hours: 12,
		known,
		level: 3,
		staffCases: 1,
		staffDays: 12,
	};
}

/* -------------------------------- checks ---------------------------------- */

const plural = (n: number, one: string) =>
	`${fullNumber(n)} ${n === 1 ? one : `${one}s`}`;

/** "You have 40 hours." or "You have 40 hours. 60 hours to go." */
const progressLine = (
	lead: string,
	have: number,
	need: number,
	unit: string
) =>
	have >= need ? `${lead}.` : `${lead}. ${plural(need - have, unit)} to go.`;

type CheckFn = (
	rules: EligibilityRules,
	s: EligibilitySignals
) => EligibilityCheck | null;

const hoursCheck: CheckFn = (rules, s) => {
	const need = rules.hours;
	if (need === undefined) {
		return null;
	}
	return {
		detail: progressLine(
			`You have ${plural(s.hours, "hour")}`,
			s.hours,
			need,
			"hour"
		),
		have: s.hours,
		key: "hours",
		label: `${need} hours on Titan servers`,
		met: s.hours >= need,
		need,
		unit: "hours",
	};
};

const activeDaysCheck: CheckFn = (rules, s) => {
	const rule = rules.activeDays;
	if (!rule) {
		return null;
	}
	return {
		detail: `You played on ${plural(s.activeDays, "day")} of the last ${rule.window}.`,
		have: s.activeDays,
		key: "activeDays",
		label: `Played on ${rule.days} of the last ${rule.window} days`,
		met: s.activeDays >= rule.days,
		need: rule.days,
		unit: "days",
	};
};

const levelCheck: CheckFn = (rules, s) => {
	const need = rules.level;
	if (need === undefined) {
		return null;
	}
	return {
		detail: `You're level ${fullNumber(s.level)}, counting all XP you ever earned.`,
		have: s.level,
		key: "level",
		label: `Level ${need} or higher`,
		met: s.level >= need,
		need,
		unit: "level",
	};
};

const moderatorDaysCheck: CheckFn = (rules, s) => {
	const need = rules.moderatorDays;
	if (need === undefined) {
		return null;
	}
	const have = s.staffDays ?? 0;
	return {
		detail:
			s.staffDays === null
				? "Admin comes after Moderator, and you're not a moderator yet."
				: progressLine(
						`You've been on the staff team for ${plural(have, "day")}`,
						have,
						need,
						"day"
					),
		have,
		key: "moderatorDays",
		label: `Moderator now, and for at least ${need} days`,
		met: s.staffDays !== null && have >= need,
		need,
		unit: "days",
	};
};

const staffCasesCheck: CheckFn = (rules, s) => {
	const rule = rules.staffCases;
	if (!rule) {
		return null;
	}
	return {
		detail: progressLine(
			`You handled ${fullNumber(s.staffCases)} in the last ${rule.window} days`,
			s.staffCases,
			rule.cases,
			"case"
		),
		have: s.staffCases,
		key: "staffCases",
		label: `Handled ${rule.cases} reports, tickets or appeals in the last ${rule.window} days`,
		met: s.staffCases >= rule.cases,
		need: rule.cases,
		unit: "cases",
	};
};

const accountDaysCheck: CheckFn = (rules, s) => {
	const need = rules.accountDays;
	if (need === undefined) {
		return null;
	}
	return {
		detail: progressLine(
			`Your account is ${plural(s.accountDays, "day")} old`,
			s.accountDays,
			need,
			"day"
		),
		have: s.accountDays,
		key: "accountDays",
		label: `Account at least ${need} days old`,
		met: s.accountDays >= need,
		need,
		unit: "days",
	};
};

const discordCheck: CheckFn = (rules, s) => {
	if (!rules.discord) {
		return null;
	}
	return {
		detail: s.discord
			? "Linked in Settings, Connections."
			: "Link it in Settings, Connections, so staff can reach you.",
		have: s.discord ? 1 : 0,
		key: "discord",
		label: "Discord linked to your account",
		met: s.discord,
		need: 1,
		unit: "yes",
	};
};

/** Days since the last ban, as a line under the check. */
function banLine(since: number | null, days: number): string {
	if (since === null) {
		return "You have never been banned.";
	}
	return progressLine(
		`Your last ban was ${plural(since, "day")} ago`,
		since,
		days,
		"day"
	);
}

const cleanRecordCheck: CheckFn = (rules, s) => {
	const days = rules.cleanDays;
	if (days === undefined) {
		return null;
	}
	const label =
		days === 0 ? "No active ban" : `No bans in the last ${days} days`;
	if (days === 0 || s.activeBan) {
		return {
			detail: s.activeBan ? "You have an active ban." : "Your record is clean.",
			have: s.activeBan ? 0 : 1,
			key: "cleanRecord",
			label,
			met: !s.activeBan,
			need: 1,
			unit: "yes",
		};
	}
	const since = s.daysSinceBan;
	const have = since === null ? days : Math.min(since, days);
	return {
		detail: banLine(since, days),
		have,
		key: "cleanRecord",
		label,
		met: have >= days,
		need: days,
		unit: "days",
	};
};

const CHECKS: Record<EligibilityCheckKey, CheckFn> = {
	accountDays: accountDaysCheck,
	activeDays: activeDaysCheck,
	cleanRecord: cleanRecordCheck,
	discord: discordCheck,
	hours: hoursCheck,
	level: levelCheck,
	moderatorDays: moderatorDaysCheck,
	staffCases: staffCasesCheck,
};

/** The checklist of `position` for these signals. */
export function evaluate(
	position: StaffPosition,
	signals: EligibilitySignals,
	viewAs: ViewAs | null = null
): Eligibility {
	const rules = ELIGIBILITY_RULES[position];
	const checks = ELIGIBILITY_CHECKS.map((k) =>
		CHECKS[k](rules, signals)
	).filter((c): c is EligibilityCheck => c !== null);
	return {
		checks,
		eligible: checks.every((c) => c.met),
		known: signals.known,
		position,
		viewAs,
	};
}

/**
 * Checklist of `position` for `actor`. `viewAs` is honoured for staff only
 * (the preview); everybody else always gets their own account.
 */
export async function eligibilityFor(
	actor: Actor,
	position: StaffPosition,
	viewAs: ViewAs | null = null
): Promise<Eligibility> {
	const signals = await loadSignals(actor);
	const as = isStaffRole(actor.role) ? viewAs : null;
	if (as === "eligible") {
		return evaluate(
			position,
			eligibleSignals(ELIGIBILITY_RULES[position], signals.known),
			as
		);
	}
	if (as === "ineligible") {
		return evaluate(position, ineligibleSignals(signals.known), as);
	}
	return evaluate(position, signals);
}

/** Met / total checks of every position, from one read of the signals. */
export async function eligibilitySummary(actor: Actor) {
	const signals = await loadSignals(actor);
	return Object.fromEntries(
		STAFF_POSITIONS.map((p) => {
			const { checks, eligible } = evaluate(p, signals);
			return [
				p,
				{
					eligible,
					met: checks.filter((c) => c.met).length,
					total: checks.length,
				},
			];
		})
	) as Record<StaffPosition, { eligible: boolean; met: number; total: number }>;
}

/** Why `actor` misses the requirements of `position`, or null when they meet them. */
export function ineligibleReason(e: Eligibility): string | null {
	const missing = e.checks.filter((c) => !c.met).map((c) => c.label);
	return missing.length === 0
		? null
		: `You don't meet every requirement yet: ${missing.join(", ")}.`;
}

/** Refuse a real submit from an applicant who misses any requirement. */
export async function assertEligible(actor: Actor, position: StaffPosition) {
	const reason = ineligibleReason(await eligibilityFor(actor, position));
	if (reason) {
		throw new SupportError(403, "NOT_ELIGIBLE", reason);
	}
}
