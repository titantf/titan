// Staff: take a title away from its current holder (cheating).
//
// The row keeps the player, the number and who revoked it and why. The chip
// and any XP boost end at once, and the title RESTS until it moves: it does
// not pass to second place (one simple rule, and no second player is
// rewarded for a period that may have been spoiled for everybody).
import { DomainError } from "@hype/contracts/errors";
import { titleDef } from "@hype/contracts/titles-catalog";
import { DailyTitleModel } from "@hype/db";
import { isObjectIdString } from "@hype/db/lib/text";
import { withTransaction } from "@hype/db/lib/tx";
import type { StaffActor } from "../admin/logs";
import { logStaffAction } from "../admin/logs";
import { notify } from "../core/notifications";

import { refreshGameTitles } from "./game-tag";
import { clearTitleHolders } from "./holders";
import { clearTitleRaces } from "./race";

export class TitleError extends DomainError {}

const notFound = () => new TitleError(404, "TITLE_NOT_FOUND", "No such title");

export async function revokeTitle(
	rowId: string,
	actor: StaffActor,
	reason: string,
	now: Date = new Date()
): Promise<{ id: string; revoked: true; titleId: string }> {
	if (!isObjectIdString(rowId)) {
		throw notFound();
	}
	const result = await withTransaction(async (session) => {
		const row = await DailyTitleModel.findById(rowId, null, { session }).lean();
		if (!row) {
			throw notFound();
		}
		if (!row.userId) {
			throw new TitleError(409, "TITLE_NOT_HELD", "Nobody holds this title");
		}
		if (row.revokedAt) {
			throw new TitleError(
				409,
				"TITLE_ALREADY_REVOKED",
				"This title was already taken away"
			);
		}
		if (row.endsAt.getTime() <= now.getTime()) {
			throw new TitleError(
				409,
				"TITLE_PERIOD_OVER",
				"This title has already moved on"
			);
		}
		// Guarded on `revokedAt`: two staff members at once revoke it once.
		const updated = await DailyTitleModel.updateOne(
			{ _id: row._id, revokedAt: { $exists: false } },
			{
				$set: {
					revokedAt: now,
					revokedById: actor.id,
					revokedReason: reason,
				},
			},
			{ session }
		);
		if (updated.modifiedCount !== 1) {
			throw new TitleError(
				409,
				"TITLE_ALREADY_REVOKED",
				"This title was already taken away"
			);
		}
		const name = titleDef(row.titleId)?.name ?? row.titleId;
		await logStaffAction(
			actor,
			`took the title "${name}" (${row.titleId}, ${row.day}) away from <${row.steamId ?? ""}> (number ${row.value}). Reason: ${reason}`,
			{ session }
		);
		await notify(
			{
				category: "system",
				href: "/titles",
				message: `Staff took your ${name} title away. It rests until it moves on. Open a support ticket if you think this is a mistake.`,
				payload: { day: row.day, titleId: row.titleId },
				push: false,
				recipientId: String(row.userId),
				title: "Title taken away",
				type: "title.revoked",
			},
			session
		);
		return {
			id: String(row._id),
			revoked: true as const,
			steamId: row.steamId ?? null,
			titleId: row.titleId,
		};
	});
	clearTitleHolders();
	clearTitleRaces();
	// A connected player's chat tag goes too (the XP boost is already gone).
	await refreshGameTitles([result.steamId], now);
	return { id: result.id, revoked: true, titleId: result.titleId };
}
