// Staff review of a "Sponsorship Request" ticket: the request behind the
// ticket and the explicit "Approve sponsorship" action, which marks the
// request approved and gives the requester the YouTuber creator tag through
// the one creator write path (players-chat `setCreator`). Closing, rejecting
// or reopening the ticket sets nothing.
import type { SponsorshipReview } from "@hype/contracts/creator";
import type { mongoose } from "@hype/db";
import {
	SponsorshipRequestModel,
	SupportTicketModel,
	UserModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import {
	getCreator,
	parseCreatorHandle,
	setCreator,
} from "../../game/players-chat/creator";
import {
	SupportError,
	supportConflict,
	supportForbidden,
	supportNotFound,
} from "../errors";
import type { Actor } from "../tickets";

type ClientSession = mongoose.ClientSession;

interface RequestRow {
	_id: unknown;
	approvedAt?: Date | null;
	approvedBy?: unknown;
	createdAt?: Date | null;
	link?: string;
	status?: string | null;
	steamId?: string | null;
	userId: unknown;
	youtubeHandle?: string | null;
}

async function requestOfTicket(
	number: number,
	session?: ClientSession
): Promise<RequestRow> {
	const ticket = await SupportTicketModel.findOne({ number }, { _id: 1 })
		.session(session ?? null)
		.lean<{ _id: mongoose.Types.ObjectId }>();
	if (!ticket) {
		throw supportNotFound("This ticket does not exist.");
	}
	const request = await SponsorshipRequestModel.findOne({
		ticketId: ticket._id,
	})
		.session(session ?? null)
		.lean<RequestRow>();
	if (!request) {
		throw supportNotFound("This ticket has no sponsorship request.");
	}
	return request;
}

/** GET /api/support/admin/tickets/:number/sponsorship */
export async function getSponsorshipReview(
	number: number
): Promise<SponsorshipReview> {
	const r = await requestOfTicket(number);
	const approverId = r.approvedBy ? String(r.approvedBy) : null;
	const [approver, current] = await Promise.all([
		approverId
			? UserModel.findById(approverId, { name: 1 }).lean<{ name?: string }>()
			: null,
		r.steamId ? getCreator(r.steamId) : null,
	]);
	return {
		approvedAt: r.approvedAt ? r.approvedAt.toISOString() : null,
		approvedBy: approverId
			? { id: approverId, name: approver?.name ?? "Unknown" }
			: null,
		createdAt: r.createdAt ? r.createdAt.toISOString() : null,
		current,
		id: String(r._id),
		link: r.link ?? "",
		status: r.status === "approved" ? "approved" : "pending",
		steamId: r.steamId || null,
		youtubeHandle: r.youtubeHandle ?? "",
	};
}

/**
 * "Approve sponsorship": mark the request approved (status, approvedBy,
 * approvedAt) and set the requester's YouTube creator tag to `youtube` (the
 * stored handle or the staff correction of it), in one transaction.
 */
export async function approveSponsorship(
	number: number,
	actor: Actor,
	input: { youtube: string }
): Promise<SponsorshipReview> {
	const youtube = parseCreatorHandle(input.youtube);
	await withTransaction(async (session) => {
		const r = await requestOfTicket(number, session);
		if (r.status === "approved") {
			throw supportConflict(
				"ALREADY_APPROVED",
				"This sponsorship is already approved."
			);
		}
		if (!r.steamId) {
			throw new SupportError(
				409,
				"NO_STEAM_ID",
				"This request was sent without a Steam account, so it cannot give a creator tag."
			);
		}
		if (String(r.userId) === actor.userId) {
			throw supportForbidden("You cannot approve your own sponsorship.");
		}
		const done = await SponsorshipRequestModel.updateOne(
			{ _id: r._id, status: { $ne: "approved" } },
			{
				$set: {
					approvedAt: new Date(),
					approvedBy: actor.userId,
					status: "approved",
					youtubeHandle: youtube,
				},
			},
			{ session }
		);
		if (done.modifiedCount !== 1) {
			throw supportConflict(
				"ALREADY_APPROVED",
				"This sponsorship is already approved."
			);
		}
		await setCreator(
			r.steamId,
			{ youtube },
			{ id: actor.userId, name: actor.name, steamId: actor.steamId },
			"sponsorship",
			{ session }
		);
	});
	return await getSponsorshipReview(number);
}
