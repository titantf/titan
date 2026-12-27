// Rows in the staff log for events staff make or edit for someone else. The
// main host owns an event, so a host's own change has none. Approve, reject,
// remove and restore write theirs in ./moderation.
import { fieldChanges } from "../admin/log-changes";
import { logStaffAction } from "../admin/logs";
import { type Actor, type EventLean, isHost, isStaff } from "./access";
import { label, staffActor } from "./moderation";
import type { Session } from "./types";

type Hosted = Pick<EventLean, "_id" | "hostId" | "hostSteamId" | "title">;
type Edited = Omit<Hosted, "_id"> &
	Pick<EventLean, "endAt" | "startAt"> & {
		boosts: string[];
		pending?: boolean;
	};

const hostOf = ({ hostId, hostSteamId }: Omit<Hosted, "_id" | "title">) =>
	hostSteamId || (hostId ? `user ${String(hostId)}` : "Titan");

/** Staff made an event that another player hosts. */
export async function logCreatedForHost(
	actor: Actor,
	event: Hosted,
	session: Session
): Promise<void> {
	if (!(isStaff(actor) && event.hostId) || isHost(actor, event)) {
		return;
	}
	await logStaffAction(
		staffActor(actor),
		`created ${label(event)} for ${hostOf(event)}`,
		{ session }
	);
}

/** Staff edited an event they are not the main host of. */
export async function logStaffEdit(
	actor: Actor,
	before: Hosted & { boosts: string[] },
	after: Edited,
	session: Session
): Promise<void> {
	if (!isStaff(actor) || isHost(actor, before)) {
		return;
	}
	const { hostId, hostSteamId, pending: _review, ...fields } = after;
	await logStaffAction(
		staffActor(actor),
		`edited ${label(before)} of ${hostOf(before)}${fieldChanges(
			{ ...before, host: hostOf(before) },
			{ ...fields, host: hostOf({ hostId, hostSteamId }) }
		)}`,
		{ session }
	);
}
