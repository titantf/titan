// A giveaway that ends without a winner: the host gets the items back, or the
// prize pool of the guild they came from (#6339). The
// caller has already set it to ended in the same transaction, so this runs
// once per giveaway.
import { GiveawayModel, GuildMemberModel, NotificationModel } from "@hype/db";

import { dollars } from "./common";
import { returnToPool } from "./guild-pool";
import { awardRoundItems } from "./round-holds";
import type { GiveawayDoc, ObjectId, Session } from "./types";

/** What holds the items of a giveaway. */
export const giveawayLock = (g: { _id: ObjectId }) => ({
	refId: g._id,
	refType: "Giveaway",
});

/** The page of the giveaway, or their items for a host who may not open it. */
async function pageFor(g: GiveawayDoc, session: Session): Promise<string> {
	const open =
		!g.guildOnly ||
		(await GuildMemberModel.exists({
			guildId: g.guildId,
			userId: g.hostId,
		}).session(session));
	return open ? `/casino/giveaways/${g.number}` : "/inventory";
}

/** `why` starts the sentence that tells the host: "Your giveaway had no winner". */
export async function returnToHost(
	g: GiveawayDoc,
	why: string,
	session: Session
): Promise<void> {
	if (g.fromPool) {
		await returnToPool(g, giveawayLock(g), session);
	} else {
		await awardRoundItems(
			giveawayLock(g),
			{ steamId: g.hostSteamId, userId: g.hostId },
			session
		);
	}
	await GiveawayModel.updateOne(
		{ _id: g._id },
		{
			$set: {
				entryCount: 0,
				returnedToHost: true,
				...(g.fromPool
					? {}
					: { winnerId: g.hostId, winnerSteamId: g.hostSteamId }),
			},
		},
		{ session }
	);
	await NotificationModel.create(
		[
			{
				category: "system",
				message: `${why}, so we returned $${dollars(g.pot, 2)} worth of items to ${g.fromPool ? "the prize pool of the guild" : "your inventory"}.`,
				payload: {
					giveaway: g.number,
					giveawayId: String(g._id),
					href: await pageFor(g, session),
				},
				recipientId: g.hostId,
				title: `Giveaway #${g.number}`,
				type: "casino.giveaway.returned",
			},
		],
		{ session }
	);
}
