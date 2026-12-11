// The Climb: the class and team a player climbs as, saved per account.
import type { ClimbLook } from "@hype/contracts/climb";
import { ClimbLookModel, mongoose } from "@hype/db";

export async function getLook(userId: string): Promise<ClimbLook | null> {
	const row = await ClimbLookModel.findOne({
		userId: new mongoose.Types.ObjectId(userId),
	})
		.select({ cls: 1, team: 1 })
		.lean<ClimbLook>();
	return row ? { cls: row.cls, team: row.team } : null;
}

export async function setLook(
	userId: string,
	look: ClimbLook
): Promise<ClimbLook> {
	await ClimbLookModel.updateOne(
		{ userId: new mongoose.Types.ObjectId(userId) },
		{ $set: { cls: look.cls, team: look.team } },
		{ upsert: true }
	);
	return { cls: look.cls, team: look.team };
}
