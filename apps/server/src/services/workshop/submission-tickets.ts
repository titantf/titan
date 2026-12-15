// Reward tickets for accepted workshop items: accepting a submission credits
// its author once per submission (keyed on the submission id); a moderator
// closing or deleting it again takes the tickets back. A moderator accepting
// their own submission earns nothing.
import { grantForApproval, reverseApproval } from "../reward-tickets/grants";
import { getTicketSettings } from "../reward-tickets/settings";
import type { Actor, ClientSession } from "./common";

interface SubmissionRef {
	_id: unknown;
	userId: unknown;
}

/** Tickets credited by this acceptance (0 when already credited or own). */
export async function grantWorkshopTickets(
	actor: Actor,
	doc: SubmissionRef,
	session: ClientSession
): Promise<number> {
	if (String(doc.userId) === actor.id) {
		return 0;
	}
	const { perWorkshop } = await getTicketSettings(session);
	const tickets = await grantForApproval(
		{
			actorId: actor.id,
			amount: perWorkshop,
			source: "workshop",
			sourceId: String(doc._id),
			userId: String(doc.userId),
		},
		session
	);
	return tickets ?? 0;
}

/** Take back the tickets of a standing acceptance (no-op without one). */
export async function reverseWorkshopTickets(
	actor: Actor,
	doc: SubmissionRef,
	reason: string,
	session: ClientSession
): Promise<number> {
	return (
		(await reverseApproval(
			{
				actorId: actor.id,
				note: reason,
				source: "workshop",
				sourceId: String(doc._id),
			},
			session
		)) ?? 0
	);
}
