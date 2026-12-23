// The co-hosts of an event (#1148): up to four players who may see it while it
// waits for review, edit it and link their own contracts. The main host stays
// the owner: only they or staff change the list, delete the event or hand it
// over. A co-host may take themself off, and nothing else.
import { mongoose, UserModel } from "@hype/db";

import {
	type Actor,
	EventError,
	type EventLean,
	isCoHost,
	isHost,
	isStaff,
} from "./access";
import type { ObjectIdT, Session } from "./types";

const idList = (ids: string[]) => [
	...new Set(ids.map((id) => id.toLowerCase())),
];

const sameIds = (a: string[], b: string[]) =>
	a.length === b.length && a.every((id) => b.includes(id));

const stored = (event: Pick<EventLean, "coHostIds">) =>
	(event.coHostIds ?? []).map(String);

const mayChangeList = (actor: Actor, event: Pick<EventLean, "hostId">) =>
	isHost(actor, event) || isStaff(actor);

/**
 * True when the edit is a co-host taking themself off: the list they send is
 * the stored one without them. (The main host and staff edit it freely.)
 */
export function takesSelfOff(
	actor: Actor,
	root: EventLean,
	requested: string[] | undefined
): boolean {
	if (!(requested && isCoHost(actor, root)) || mayChangeList(actor, root)) {
		return false;
	}
	const others = stored(root).filter((id) => id !== actor.userId);
	return sameIds(others, idList(requested));
}

/** Refuses ids that are not players here. */
async function mustBePlayers(ids: string[], session?: Session) {
	const found = await UserModel.countDocuments({ _id: { $in: ids } }).session(
		session ?? null
	);
	if (found < ids.length) {
		throw new EventError("NOT_FOUND", "That co-host is not a player here");
	}
}

/**
 * The co-hosts after a save whose main host is `hostId`. `requested` left out
 * keeps the stored list (an older client's edit). `root` is null for a new
 * event, whose creator may name them. Someone who is on the list may stay
 * whatever became of their account; each new one must be a player. The main
 * host is never a co-host too.
 */
export async function coHostsAfter(
	actor: Actor,
	requested: string[] | undefined,
	root: EventLean | null,
	hostId: ObjectIdT | null,
	session?: Session
): Promise<ObjectIdT[]> {
	const current = root ? stored(root) : [];
	const ids = requested ? idList(requested) : current;
	if (root && !mayChangeList(actor, root) && !sameIds(ids, current)) {
		throw new EventError(
			"FORBIDDEN",
			"Only the main host can change the co-hosts. You can only take yourself off"
		);
	}
	const kept = ids.filter((id) => id !== String(hostId));
	const added = kept.filter((id) => !current.includes(id));
	if (added.length > 0) {
		await mustBePlayers(added, session);
	}
	return kept.map((id) => new mongoose.Types.ObjectId(id));
}
