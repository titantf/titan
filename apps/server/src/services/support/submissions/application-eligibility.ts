// Eligibility of applicants in the staff console (/admin/applications,
// #1363): the checklist the apply form runs (#500, ./eligibility.ts), read
// for each applicant of a page of applications as their account stands now.
// The applicant's site role comes along for the row's status and card.
import type { ApplicantEligibility } from "@hype/contracts/admin-applications";
import type { StaffPosition } from "@hype/contracts/staff-applications";
import { UserModel } from "@hype/db";

import type { ObjectIdType } from "../mongo";
import { type EligibilitySignals, evaluate, loadSignals } from "./eligibility";

export interface Applicant {
	steamId?: string | null;
	userId: ObjectIdType;
}

export interface ApplicantFacts {
	/** Their site role now (user, mod, admin, root). */
	role: string;
	signals: EligibilitySignals;
}

/** An account the site knows nothing about: every bar unmet. */
export const NO_FACTS: ApplicantFacts = {
	role: "user",
	signals: {
		accountDays: 0,
		activeBan: false,
		activeDays: 0,
		daysSinceBan: null,
		discord: false,
		hours: 0,
		known: { email: null, nickname: null, steamProfile: null },
		level: 1,
		staffCases: 0,
		staffDays: null,
	},
};

/** Applicants read at once (a few small queries each). */
const PARALLEL = 10;

interface UserDoc {
	_id: ObjectIdType;
	name?: string;
	role?: string;
	steamId?: string;
}

/** The role and eligibility signals of every applicant, by user id. */
export async function loadApplicantFacts(
	applicants: Applicant[],
	now = Date.now()
): Promise<Map<string, ApplicantFacts>> {
	const steamOf = new Map<string, string | null>();
	for (const a of applicants) {
		const id = String(a.userId);
		steamOf.set(id, steamOf.get(id) || a.steamId || null);
	}
	const ids = [...steamOf.keys()];
	const out = new Map<string, ApplicantFacts>();
	if (ids.length === 0) {
		return out;
	}
	const users = await UserModel.find(
		{ _id: { $in: ids } },
		{ name: 1, role: 1, steamId: 1 }
	)
		.lean<UserDoc[]>()
		.exec();
	const userOf = new Map(users.map((u) => [String(u._id), u]));
	for (let i = 0; i < ids.length; i += PARALLEL) {
		// biome-ignore lint/performance/noAwaitInLoops: PARALLEL applicants at a time, so a long list does not flood the database
		await Promise.all(
			ids.slice(i, i + PARALLEL).map(async (id) => {
				const user = userOf.get(id);
				const role = user?.role || "user";
				const signals = await loadSignals(
					{
						name: user?.name ?? "",
						role,
						steamId: user?.steamId || steamOf.get(id) || null,
						userId: id,
					},
					now
				);
				out.set(id, { role, signals });
			})
		);
	}
	return out;
}

/** The checklist of `position` for an applicant, without their email. */
export function applicantEligibility(
	position: StaffPosition,
	facts: ApplicantFacts
): ApplicantEligibility {
	const { checks, eligible } = evaluate(position, facts.signals);
	return { checks, eligible };
}
