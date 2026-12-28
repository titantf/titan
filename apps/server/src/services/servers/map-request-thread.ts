// The conversation of a map request (#1629). A request is a `MapRequest` row
// with staff's decision; what the player and staff write to each other is a
// record like a support ticket's (../support/cases.ts), so notices, emails,
// Discord cards and staff XP are the same as for a ticket.
import type {
	MapRequestStatus,
	MapRequestType,
} from "@hype/contracts/staff-maps-commands";
import {
	MapRequestModel,
	MapRequestThreadModel,
	type mongoose,
	TICKET_STATUS,
	type TicketStatus,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { type CaseSummary, casesById, storeOfId } from "../support/cases";
import { mapRequestCategory } from "../support/categories";
import {
	type Actor,
	type AfterCommit,
	openTicket,
	storeTicketClose,
	storeTicketReply,
} from "../support/tickets";

type ObjectId = mongoose.Types.ObjectId;

/** Open, or the player answered. */
const NEEDS_REPLY = [TICKET_STATUS.open, TICKET_STATUS.userReply];

/** Store a player's request with its conversation, both or neither. */
export async function createMapRequest(
	actor: Actor & { steamId: string },
	input: { link: string; mapName: string; reason: string; type: MapRequestType }
) {
	return await withTransaction(async (session) => {
		const thread = await openTicket({
			actor,
			category: mapRequestCategory(input.type),
			message: input.link ? `${input.link}\n\n${input.reason}` : input.reason,
			session,
			subject: input.mapName,
		});
		const [request] = await MapRequestModel.create(
			[
				{
					link: input.link,
					mapName: input.mapName,
					reason: input.reason,
					steamId: actor.steamId,
					ticketId: thread._id,
					type: input.type,
					userId: actor.userId,
				},
			],
			{ session }
		);
		if (!request) {
			throw new Error("map request insert failed");
		}
		return { number: thread.number, request };
	});
}

/** Number and status of the conversations of some requests, by conversation id. */
export const mapRequestThreads = (
	requests: readonly { ticketId?: ObjectId | null }[]
): Promise<Map<string, CaseSummary>> =>
	casesById(requests.flatMap((r) => (r.ticketId ? [r.ticketId] : [])));

/** The player wrote after staff decided, and nobody has answered yet. */
export const threadNeedsReply = (
	request: { status: string },
	thread: CaseSummary | undefined
): boolean =>
	request.status !== "open" &&
	thread !== undefined &&
	NEEDS_REPLY.some((status) => status === thread.status);

/** Requests that wait for staff: no decision yet, or an unanswered player. */
export async function waitingMapRequests(): Promise<Record<string, unknown>> {
	const unanswered = await MapRequestThreadModel.distinct("_id", {
		status: { $in: NEEDS_REPLY },
	});
	return { $or: [{ status: "open" }, { ticketId: { $in: unanswered } }] };
}

export const countWaitingMapRequests = async (): Promise<number> =>
	await MapRequestModel.countDocuments(await waitingMapRequests());

interface Decision {
	reviewNote?: string | null;
	status: string;
}

const CLOSES: ReadonlySet<string> = new Set<MapRequestStatus>([
	"done",
	"rejected",
]);

/**
 * Tells the player staff's decision in the conversation: the note is a staff
 * reply, "rejected" and "done" close it, reopening the request reopens it. The
 * same decision saved twice is told once. Stored in the transaction of the
 * decision; the caller runs the answer, if any, once that is committed.
 */
export async function postMapDecision(
	{
		actor,
		after,
		before,
		ticketId,
	}: {
		actor: Actor;
		after: Decision;
		before: Decision;
		ticketId: ObjectId | null | undefined;
	},
	session: mongoose.ClientSession
): Promise<AfterCommit | null> {
	const note = after.reviewNote ?? "";
	const changed = before.status !== after.status;
	if (!(ticketId && (changed || note !== (before.reviewNote ?? "")))) {
		return null;
	}
	const { records } = await storeOfId(ticketId, session);
	const thread = await records
		.findOne({ _id: ticketId }, { number: 1 })
		.session(session)
		.lean<{ number: number }>();
	if (!thread) {
		return null;
	}
	const setStatus = (status: TicketStatus) =>
		records.updateOne({ _id: ticketId }, { $set: { status } }, { session });
	const close = CLOSES.has(after.status);
	if (after.status === "open") {
		await setStatus(TICKET_STATUS.open);
		return null;
	}
	if (note) {
		const reply = await storeTicketReply(thread.number, actor, note, {
			asStaff: true,
			close,
			session,
		});
		return reply.after;
	}
	if (close) {
		return await storeTicketClose(thread.number, actor, {
			asStaff: true,
			session,
		});
	}
	if (changed) {
		await setStatus(TICKET_STATUS.supportReply);
	}
	return null;
}
