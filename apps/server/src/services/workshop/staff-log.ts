// Rows in the staff log for what staff do to someone else's community vote or
// Workshop submission. The routes are open to every player, so the audit
// trail of the staff routes (lib/staff-audit.ts) does not write them.
import { VoteOptionModel } from "@hype/db";

import { fieldChanges } from "../admin/log-changes";
import { logStaffAction } from "../admin/logs";
import type { Actor, ClientSession, ObjectId } from "./common";

interface Owned {
	_id: ObjectId;
	steamId?: string | null;
	title: string;
	userId: ObjectId;
}

/** Not their own: only staff get this far with someone else's. */
const actsAsStaff = (actor: Actor, item: Owned) =>
	String(item.userId) !== actor.id;

/** One row, in the transaction of the change. The owner's own change has none. */
export async function logIfStaff(
	actor: Actor,
	action: `${string} ${"vote" | "workshop submission"}`,
	item: Owned,
	detail: string,
	session: ClientSession
): Promise<void> {
	if (!actsAsStaff(actor, item)) {
		return;
	}
	const owner = item.steamId || `user ${String(item.userId)}`;
	await logStaffAction(
		{ id: actor.id, name: actor.name || "Staff", steamId: actor.steamId },
		`${action} ${String(item._id)} "${item.title}" of ${owner}${detail}`,
		{ session }
	);
}

/**
 * The row of an edited vote; call it before the edit is written. `options` are
 * the new ones, or null when the edit leaves them alone.
 */
export async function logVoteEdit(
	actor: Actor,
	vote: Owned,
	set: Record<string, unknown>,
	options: string[] | null,
	session: ClientSession
): Promise<void> {
	if (!actsAsStaff(actor, vote)) {
		return;
	}
	const rows = await VoteOptionModel.find({ voteId: vote._id }, { text: 1 })
		.sort("position _id")
		.session(session)
		.lean();
	const before = { ...vote, options: rows.map((row) => row.text) };
	const after = options ? { ...set, options } : set;
	await logIfStaff(
		actor,
		"edited vote",
		vote,
		fieldChanges(before, after),
		session
	);
}
