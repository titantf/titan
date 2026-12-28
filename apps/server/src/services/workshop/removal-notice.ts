// The message to a creator whose submission or vote staff deleted (#4227). Its
// own page is gone, so the message opens the list of what they made.
import {
	type Actor,
	type ClientSession,
	notifyUser,
	type ObjectId,
} from "./common";

const KINDS = {
	submission: {
		href: "/workshop/mine",
		title: "Workshop Submission Removed",
		type: "workshop.removed",
	},
	vote: {
		href: "/forum/votes/mine",
		title: "Vote Removed",
		type: "vote.removed",
	},
} as const;

/** In the transaction of the delete. Who deletes their own hears nothing. */
export async function tellRemoved(
	actor: Actor,
	kind: keyof typeof KINDS,
	{ label, userId }: { label: string; userId: ObjectId },
	reason: string,
	session: ClientSession
): Promise<void> {
	if (String(userId) === actor.id) {
		return;
	}
	const { href, title, type } = KINDS[kind];
	const why = reason ? ` (Reason: ${reason})` : "";
	await notifyUser(
		userId,
		{
			message: `${label} was removed by a moderator.${why}`,
			payload: { href },
			title,
			type,
		},
		session
	);
}
