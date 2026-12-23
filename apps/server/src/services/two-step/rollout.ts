// The switch of staff two-step sign-in and the way back in for a lost device,
// the owner's too. Only scripts/two-step.ts calls this, on the server: no
// route writes the policy.
import { hasRole, highestRole, type Role } from "@hype/auth";
import {
	RoleGrantModel,
	TWO_STEP_POLICY_ID,
	TwoStepPolicyModel,
	UserModel,
} from "@hype/db";

import { logStaffAction } from "../admin/logs";
import { notify } from "../core/notifications";
import { roleFromFlags } from "../core/roles";
import { forgetStaffPolicy } from "./policy";
import { resetTwoStep, withTwoStep } from "./store";

/** After a reset on the server, the first method needs no code by email. */
const NO_EMAIL_MS = 24 * 60 * 60_000;
const STAFF_ROLE = /mod|admin|root/;
const STEAM_ID = /^\d{17}$/;

/** Who the staff log names for a change made on the server. */
const SERVER = { id: null, name: "Server script" } as const;

export interface StaffAccount {
	hasTwoStep: boolean;
	id: string;
	name: string;
	role: Role;
	steamId: string | null;
}

/** Every signed-up staff account, with whether it has a second step. */
export async function staffAccounts(): Promise<StaffAccount[]> {
	const users = await UserModel.find({ role: STAFF_ROLE })
		.select({ name: 1, role: 1, steamId: 1 })
		.lean<
			{
				_id: unknown;
				name?: string;
				role?: string;
				steamId?: string | null;
			}[]
		>();
	const staff = users.filter((user) => hasRole(user.role, "mod"));
	const secured = await withTwoStep(staff.map((user) => String(user._id)));
	return staff.map((user) => ({
		hasTwoStep: secured.has(String(user._id)),
		id: String(user._id),
		name: user.name ?? "",
		role: highestRole(user.role),
		steamId: user.steamId ?? null,
	}));
}

export interface RolloutStatus {
	enforceAt: Date | null;
	/** Owners whose role ends by itself on a date. */
	ownersEnding: number;
	staff: StaffAccount[];
}

/** How many of these owners lose the role on a date: nobody may be left. */
async function countOwnersEnding(staff: StaffAccount[]): Promise<number> {
	const steamIds = staff.flatMap((person) =>
		person.role === "root" && person.steamId ? [person.steamId] : []
	);
	const grants = await RoleGrantModel.find({
		expiresAt: { $ne: null },
		steamId: { $in: steamIds },
	})
		.select({ flags: 1 })
		.lean<{ flags: string }[]>();
	return grants.filter((grant) => roleFromFlags(grant.flags) === "root").length;
}

export async function rolloutStatus(): Promise<RolloutStatus> {
	const [policy, staff] = await Promise.all([
		TwoStepPolicyModel.findById(TWO_STEP_POLICY_ID).lean<{
			enforceAt: Date;
		}>(),
		staffAccounts(),
	]);
	return {
		enforceAt: policy?.enforceAt ?? null,
		ownersEnding: await countOwnersEnding(staff),
		staff,
	};
}

/**
 * Switch the rule on. It holds at once: staff without a second step meet the
 * setup page on their next staff page, and keep everything a player has.
 */
export async function switchOn(
	now = new Date()
): Promise<{ enforceAt: Date; told: number }> {
	if (await TwoStepPolicyModel.exists({ _id: TWO_STEP_POLICY_ID })) {
		throw new Error("The rule is on already; see the status");
	}
	const staff = await staffAccounts();
	await TwoStepPolicyModel.create({ _id: TWO_STEP_POLICY_ID, enforceAt: now });
	forgetStaffPolicy();
	await logStaffAction(
		SERVER,
		"switched two-step sign-in for staff on for everyone"
	);
	const missing = staff.filter((person) => !person.hasTwoStep);
	for (const person of missing) {
		// biome-ignore lint/performance/noAwaitInLoops: a handful of people
		await notify({
			href: "/two-step",
			message:
				"Staff accounts now need two-step sign-in. Add an authenticator app or a passkey: any staff page takes you there, and you carry on right after.",
			recipientId: person.id,
			title: "Set up two-step sign-in",
			type: "security.two_step",
		});
	}
	return { enforceAt: now, told: missing.length };
}

/** Switch the rule off for everyone; what people set up stays. */
export async function switchOff(): Promise<boolean> {
	const result = await TwoStepPolicyModel.deleteOne({
		_id: TWO_STEP_POLICY_ID,
	});
	forgetStaffPolicy();
	if (result.deletedCount === 1) {
		await logStaffAction(
			SERVER,
			"switched two-step sign-in for staff off for everyone"
		);
	}
	return result.deletedCount === 1;
}

/** The account a reset is for, looked up by SteamID64. */
export async function findStaff(steamId: string): Promise<StaffAccount> {
	if (!STEAM_ID.test(steamId)) {
		throw new Error("Give a SteamID64 (17 digits)");
	}
	const person = (await staffAccounts()).find((s) => s.steamId === steamId);
	if (!person) {
		throw new Error("No staff account has this SteamID");
	}
	return person;
}

/**
 * Lost device: works for every staff account, the only owner too. Whoever can
 * run this has the server, so for a day the new first method needs only the
 * Steam sign-in: the mailbox may be lost as well.
 */
export async function resetOnServer(
	steamId: string,
	reason: string
): Promise<{ sessions: number }> {
	const person = await findStaff(steamId);
	await logStaffAction(
		SERVER,
		`reset the two-step sign-in of ${person.name} (${steamId}) on the server (${reason})`
	);
	const result = await resetTwoStep(person.id, {
		noEmailUntil: new Date(Date.now() + NO_EMAIL_MS),
	});
	await notify({
		href: "/two-step",
		message:
			"Your two-step sign-in was reset on the server and you were signed out everywhere. Set it up again to use staff tools.",
		recipientId: person.id,
		title: "Two-step sign-in reset",
		type: "security.two_step",
	});
	return result;
}
