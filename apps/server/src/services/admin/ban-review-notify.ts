// Who hears about a ban review, and how. Every message is an inbox
// notification that is also pushed to the recipient's devices (see
// services/core/notifications.ts `notify`), written inside the caller's
// transaction so a case never opens or closes without its messages.
import { staffRoleQuery } from "@hype/auth";
import { hasRole } from "@hype/auth/lib/roles";
import { type mongoose, UserModel } from "@hype/db";

import { notify } from "../core/notifications";

type Session = mongoose.ClientSession;
type Id = string | mongoose.Types.ObjectId;

export const reviewHref = (id: Id) => `/admin/ban-reviews/${String(id)}`;

export interface StaffMember {
	id: string;
	root: boolean;
}

/** Every staff member (mod and up) who is not banned themselves. */
export async function activeStaff(session?: Session): Promise<StaffMember[]> {
	const rows = await UserModel.find(
		{ banned: { $ne: true }, role: staffRoleQuery() },
		{ role: 1 }
	)
		.session(session ?? null)
		.limit(1000)
		.lean<{ _id: mongoose.Types.ObjectId; role?: string | null }[]>();
	return rows.map((r) => ({
		id: String(r._id),
		root: hasRole(r.role ?? "", "root"),
	}));
}

export interface ReviewMessage {
	href: string;
	message: string;
	title: string;
	/** Machine type, e.g. "ban-review.opened". */
	type: string;
}

/** One message per recipient (duplicates and `except` skipped). */
export async function notifyEach(
	recipients: Iterable<Id | null | undefined>,
	msg: ReviewMessage,
	session: Session,
	except?: Id | null
): Promise<number> {
	const skip = except ? String(except) : null;
	const ids = [
		...new Set([...recipients].flatMap((id) => (id ? [String(id)] : []))),
	].filter((id) => id !== skip);
	for (const recipientId of ids) {
		// biome-ignore lint/performance/noAwaitInLoops: writes of one transaction run one at a time
		await notify({ category: "system", ...msg, recipientId }, session);
	}
	return ids.length;
}

/** "a permanent ban" / "a ban until 20 Dec 2026". */
export function banText(ban: {
	banExpiresAt?: Date | null;
	banPermanent?: boolean | null;
}): string {
	if (ban.banPermanent || !ban.banExpiresAt) {
		return "a permanent ban";
	}
	const day = ban.banExpiresAt.toLocaleDateString("en-GB", {
		day: "numeric",
		month: "short",
		timeZone: "UTC",
		year: "numeric",
	});
	return `a ban until ${day}`;
}

/** "3 to lift, 1 to uphold". */
export const tallyText = (t: { lift: number; uphold: number }) =>
	`${t.lift} to lift, ${t.uphold} to uphold`;

export function tally(votes: readonly { choice: string }[]): {
	lift: number;
	uphold: number;
} {
	let lift = 0;
	let uphold = 0;
	for (const v of votes) {
		if (v.choice === "lift") {
			lift += 1;
		} else {
			uphold += 1;
		}
	}
	return { lift, uphold };
}

/**
 * What the staff who voted to lift say about the ban (#221): false only when
 * more than half of them call it false. A tie is not false, so nobody gets a
 * strike on a split vote.
 */
export function liftIsFalseBan(
	votes: readonly { choice: string; falseBan?: boolean | null }[]
): boolean {
	const lift = votes.filter((v) => v.choice === "lift");
	return lift.filter((v) => v.falseBan === true).length * 2 > lift.length;
}
