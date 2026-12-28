// What a block ends in parties: two players who blocked each other cannot be in
// the same party (./service.ts `assertWelcome`), so an invite or a question
// between one of them and the party of the other has no answer any more.
import { type mongoose, PartyModel } from "@hype/db";

type ObjectId = mongoose.Types.ObjectId;

/** Ends the invites and questions between two players, both ways. */
export async function endPartyAsks(a: ObjectId, b: ObjectId): Promise<void> {
	await Promise.all(
		[
			{ guest: b, member: a },
			{ guest: a, member: b },
		].map(({ guest, member }) =>
			PartyModel.updateOne(
				{
					$or: [{ "invites.userId": guest }, { "requests.userId": guest }],
					"members.userId": member,
				},
				{ $pull: { invites: { userId: guest }, requests: { userId: guest } } }
			)
		)
	);
}
