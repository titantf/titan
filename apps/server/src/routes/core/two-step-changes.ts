// What every change of /api/core/two-step (./two-step.ts) goes through: who may
// change it, the staff log entry, the message to the person, the new status.
import {
	type ConfirmMethod,
	RECOVERY_CODE_COUNT,
	TWO_STEP_QUIET_MINUTES,
	type TwoStepChanged,
	type TwoStepStatus,
} from "@hype/contracts/two-step";
import { log } from "evlog";

import { errorMessage, notFound } from "../../lib/errors";
import { isFreshSignIn, reauthRequired } from "../../lib/fresh-sign-in";
import {
	type AppContext,
	currentUser,
	HttpError,
	unauthorized,
} from "../../lib/http";
import { staffActorOf } from "../../lib/staff-audit";
import {
	confirmAlways,
	confirmRequired,
	emailNeeded,
	recentlyConfirmed,
} from "../../lib/staff-gate";
import { activeStaff } from "../../services/admin/ban-review-notify";
import { logStaffAction } from "../../services/admin/logs";
import { notify } from "../../services/core/notifications";
import { LOCK_MINUTES, WrongTwoStepCode } from "../../services/two-step/checks";
import { type StaffGate, staffGateFor } from "../../services/two-step/policy";
import { loadProof, recordProof } from "../../services/two-step/proofs";
import { setupEmailOf } from "../../services/two-step/setup-email";
import {
	clearIfNoMethod,
	confirmMethodsOf,
	hasMethod,
	loadTwoStep,
	makeRecoveryCodes,
	methodCount,
	recoveryLeft,
	type StoredTwoStep,
} from "../../services/two-step/store";

export const METHOD_NAMES: Record<ConfirmMethod, string> = {
	app: "authenticator app",
	passkey: "passkey",
	recovery: "recovery code",
};

export const whoOf = (c: AppContext) => {
	const session = c.get("session");
	if (!session) {
		throw unauthorized();
	}
	return { sessionId: session.id, userId: currentUser(c).id };
};

export const quietUntil = (confirmedAt: Date) =>
	new Date(confirmedAt.getTime() + TWO_STEP_QUIET_MINUTES * 60_000);

export const accountName = (c: AppContext): string =>
	c.get("profile")?.name || currentUser(c).name || "titan.tf";

/**
 * The gate as it is now: a change in this request moved it. The role comes
 * from the gate, because `user.role` is "user" while it is closed.
 */
async function gateNow(c: AppContext): Promise<StaffGate> {
	const before = c.get("staffGate") as StaffGate;
	const { sessionId, userId } = whoOf(c);
	const now = await staffGateFor({ id: userId, role: before.role }, sessionId);
	return now ?? before;
}

/**
 * Signed in with Steam in the last 10 minutes, and after the account became
 * staff: a player's session may have started with a sign-in link by email.
 */
function isNewSignIn(c: AppContext, row: StoredTwoStep | null): boolean {
	const session = c.get("session");
	const after = row?.setupSignInAfter;
	return (
		isFreshSignIn(session) &&
		!(session && after && new Date(session.createdAt) <= after)
	);
}

export function requireNewSignIn(c: AppContext, row: StoredTwoStep | null) {
	if (!isNewSignIn(c, row)) {
		throw reauthRequired();
	}
}

export async function statusOf(c: AppContext): Promise<TwoStepStatus> {
	const { sessionId, userId } = whoOf(c);
	const [gate, row, proof] = await Promise.all([
		gateNow(c),
		loadTwoStep(userId),
		loadProof(sessionId, userId),
	]);
	const email = await setupEmailOf({ sessionId, userId }, row);
	const until = proof ? quietUntil(proof.confirmedAt) : null;
	return {
		app: row?.app ? { enabledAt: row.app.enabledAt.toISOString() } : null,
		confirmedUntil: until && until > new Date() ? until.toISOString() : null,
		email,
		enforceAt: gate.enforceAt?.toISOString() ?? null,
		freshSignIn: isNewSignIn(c, row),
		passkeys: (row?.passkeys ?? []).map((key) => ({
			createdAt: key.createdAt.toISOString(),
			id: String(key._id),
			lastUsedAt: key.lastUsedAt?.toISOString() ?? null,
			name: key.name,
		})),
		recovery: row?.recoveryMadeAt
			? {
					left: recoveryLeft(row),
					madeAt: row.recoveryMadeAt.toISOString(),
					total: RECOVERY_CODE_COUNT,
				}
			: null,
		role: gate.role,
		state: gate.state,
	};
}

/** The gate with the account's own methods and check, also while it is off. */
async function ownGate(
	c: AppContext,
	row: StoredTwoStep | null
): Promise<StaffGate> {
	const { sessionId, userId } = whoOf(c);
	const proof = await loadProof(sessionId, userId);
	return {
		...(c.get("staffGate") as StaffGate),
		confirmedAt: proof?.confirmedAt ?? null,
		methods: confirmMethodsOf(row),
	};
}

/**
 * Before a change: a check when a method exists. Else a new Steam sign-in and,
 * with a confirmed email, the code sent there. After that code the session may
 * finish the setup even when the Steam sign-in gets older than 10 minutes.
 */
export async function allowChange(
	c: AppContext
): Promise<StoredTwoStep | null> {
	const who = whoOf(c);
	const row = await loadTwoStep(who.userId);
	if (!hasMethod(row)) {
		const email = await setupEmailOf(who, row);
		if (email?.state === "done") {
			return row;
		}
		requireNewSignIn(c, row);
		if (email) {
			throw emailNeeded();
		}
		return row;
	}
	const gate = await ownGate(c, row);
	if (!recentlyConfirmed(gate)) {
		throw confirmRequired(gate, "critical");
	}
	return row;
}

/**
 * The change is made already, and its answer may hold recovery codes that are
 * shown once: a message that fails must not take the answer away.
 */
async function quietly(work: () => Promise<unknown>): Promise<void> {
	try {
		await work();
	} catch (error) {
		log.error({
			action: "two_step.message_failed",
			error: errorMessage(error),
		});
	}
}

/** Staff log entry and a message to the person, who may not have done this. */
export async function tell(c: AppContext, action: string, message: string) {
	await quietly(() => logStaffAction(staffActorOf(c), action));
	await quietly(() =>
		notify({
			href: "/settings/security",
			message: `${message} If this was not you, tell an owner now.`,
			recipientId: currentUser(c).id,
			title: "Two-step sign-in changed",
			type: "security.two_step",
		})
	);
}

/**
 * The first second step of a staff account rests on the Steam sign-in and the
 * account's email, so every other owner hears about it and can reset it. When
 * there is no other owner, the rest of the staff does.
 */
async function tellOwners(c: AppContext, what: string) {
	const { userId } = whoOf(c);
	const others = (await activeStaff()).filter((member) => member.id !== userId);
	const owners = others.filter((member) => member.root);
	const next =
		owners.length > 0
			? "reset it on the Team page and check their Steam account"
			: "tell them outside the site now: someone may be in their Steam account";
	await Promise.all(
		(owners.length > 0 ? owners : others).map((member) =>
			notify({
				href: "/admin/staff",
				message: `${accountName(c)} set up two-step sign-in with ${what}. If they did not do this, ${next}.`,
				recipientId: member.id,
				title: "A staff member set up two-step sign-in",
				type: "security.two_step",
			})
		)
	);
}

/**
 * After a method was added: the first one brings recovery codes, and counts
 * as this session's check (the person just used it).
 */
export async function added(
	c: AppContext,
	before: StoredTwoStep | null,
	what: string
): Promise<TwoStepChanged> {
	const who = whoOf(c);
	let recoveryCodes: string[] | null = null;
	if (!hasMethod(before)) {
		recoveryCodes = await makeRecoveryCodes(who.userId, { onlyFirst: true });
		await recordProof(who, null);
		await quietly(() => tellOwners(c, what));
	}
	await tell(
		c,
		`added ${what} to their two-step sign-in`,
		`You added ${what} to your account.`
	);
	return { recoveryCodes, status: await statusOf(c) };
}

/**
 * Removing the last method always asks; the rest needs a recent check. The
 * answer goes to the removal, so two at the same time cannot take both.
 */
export async function allowRemoval(
	c: AppContext,
	has: (row: StoredTwoStep) => boolean
): Promise<{ found: boolean; last: boolean }> {
	const row = await loadTwoStep(whoOf(c).userId);
	if (!(row && has(row))) {
		return { found: false, last: false };
	}
	const gate = await ownGate(c, row);
	const last = methodCount(row) <= 1;
	if (last) {
		await confirmAlways(c, gate);
	} else if (!recentlyConfirmed(gate)) {
		throw confirmRequired(gate, "critical");
	}
	return { found: true, last };
}

/** Why a removal changed nothing. */
export const notRemoved = (found: boolean, missing: string): HttpError =>
	found
		? new HttpError(
				409,
				"TWO_STEP_CHANGED",
				"Your two-step sign-in changed at the same time. Try again."
			)
		: notFound(missing);

export async function removed(
	c: AppContext,
	what: string
): Promise<TwoStepChanged> {
	const last = await clearIfNoMethod(whoOf(c).userId);
	const status = await statusOf(c);
	const next =
		status.state === "setup"
			? "Staff tools stay closed until you add one again: open any staff page to do it."
			: "Add one again to keep your account safe.";
	await tell(
		c,
		`removed ${what} from their two-step sign-in${last ? " (their last method)" : ""}`,
		last
			? `You removed ${what}, your last second step. ${next}`
			: `You removed ${what} from your account.`
	);
	return { recoveryCodes: null, status };
}

/** A failed check goes to the staff log; a pause also to the person. */
export async function failed(
	c: AppContext,
	kind: ConfirmMethod,
	error: unknown
): Promise<never> {
	const wrong = error instanceof HttpError && error.code === "WRONG_CODE";
	if (wrong) {
		await logStaffAction(
			staffActorOf(c),
			`failed a two-step check (${METHOD_NAMES[kind]})`
		);
	}
	if (error instanceof WrongTwoStepCode && error.paused) {
		await notify({
			href: "/settings/security",
			message: `Too many wrong codes were typed for your account, so codes are paused for ${LOCK_MINUTES} minutes. If this was not you, someone is signed in as you: sign out your other devices and tell an owner.`,
			recipientId: currentUser(c).id,
			title: "Wrong two-step codes",
			type: "security.two_step",
		});
	}
	throw error;
}
