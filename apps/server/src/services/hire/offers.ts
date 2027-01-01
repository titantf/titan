// "I stand as a target" and "I need a target" (#1758): one offer per player.
import { HIRE_LIMITS, type HireOfferInput } from "@hype/contracts/hire";
import { findBlockedWord } from "@hype/contracts/text-blocklist";
import { HireOfferModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { plainContractText } from "../player-contracts/text";
import { hireError } from "./errors";
import { assertMayHire } from "./gates";
import {
	type HireCtx,
	type Id,
	type OfferRow,
	playerOf,
	type Session,
} from "./types";

function cleanNote(input: string): string {
	const note = plainContractText(input);
	if (note.length > HIRE_LIMITS.noteMax) {
		throw hireError(
			"invalid",
			`The note must be at most ${HIRE_LIMITS.noteMax} characters.`
		);
	}
	if (findBlockedWord(note)) {
		throw hireError("invalid", "The note contains a word that is not allowed.");
	}
	return note;
}

/** The note to save: the one sent, or the one my offer has when none is sent (a change in game, #6427). */
async function noteOf(
	userId: Id,
	sent: string | undefined,
	session: Session
): Promise<string> {
	if (sent !== undefined) {
		return cleanNote(sent);
	}
	const mine = await HireOfferModel.findOne(
		{ active: true, userId },
		{ note: 1 },
		{ session }
	).lean<Pick<OfferRow, "note">>();
	return mine?.note ?? "";
}

/** Put up my offer, or change it. Jobs already asked for keep their terms. */
export async function saveOffer(
	userId: Id | string,
	input: HireOfferInput,
	ctx: HireCtx
): Promise<OfferRow> {
	const me = await playerOf(userId, ctx.session);
	await assertMayHire(me.userId, input.kind, ctx.now, {
		self: true,
		session: ctx.session,
	});
	const terms = {
		active: true,
		kind: input.kind,
		maxMinutes: input.maxMinutes,
		minMinutes: input.minMinutes,
		pricePerMinute: input.pricePerMinute,
		steamId: me.steamId,
	};
	return await withTransaction(
		async (session) => {
			const note = await noteOf(me.userId, input.note, session);
			// The kind says who pays, so the other kind is a new offer with its own
			// id: a player who still sees the old one cannot take this one by it.
			await HireOfferModel.deleteOne(
				{ kind: { $ne: input.kind }, userId: me.userId },
				{ session }
			);
			const offer = await HireOfferModel.findOneAndUpdate(
				{ userId: me.userId },
				{ $set: { ...terms, note } },
				{ returnDocument: "after", session, upsert: true }
			).lean<OfferRow>();
			return offer as OfferRow;
		},
		{ session: ctx.session }
	);
}

/** Take my offer down. Nothing happens when there is none. */
export async function closeOffer(
	userId: Id | string,
	ctx: HireCtx
): Promise<void> {
	await HireOfferModel.updateOne(
		{ active: true, userId },
		{ $set: { active: false } },
		{ session: ctx.session }
	);
}
