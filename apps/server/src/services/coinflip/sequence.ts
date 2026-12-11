import type { mongoose } from "@hype/db";
import { CoinflipCounterModel, CoinflipModel, JackpotModel } from "@hype/db";

type Kind = "coinflip" | "jackpot";

async function maxExisting(
	kind: Kind,
	session: mongoose.ClientSession
): Promise<number> {
	if (kind === "coinflip") {
		const doc = await CoinflipModel.findOne()
			.sort({ number: -1 })
			.select("number")
			.session(session)
			.lean<{ number: number }>();
		return doc?.number ?? 0;
	}
	const doc = await JackpotModel.findOne()
		.sort({ round: -1 })
		.select("round")
		.session(session)
		.lean<{ round: number }>();
	return doc?.round ?? 0;
}

/**
 * Next public number for a coinflip / jackpot round (inside the caller's
 * transaction, so concurrent creators conflict and retry). On first use the
 * counter is seeded past the highest imported legacy id.
 */
export async function nextNumber(
	kind: Kind,
	session: mongoose.ClientSession
): Promise<number> {
	const counter = await CoinflipCounterModel.findOneAndUpdate(
		{ _id: kind },
		{ $inc: { seq: 1 } },
		{ returnDocument: "after", session, upsert: true }
	).lean<{ seq: number }>();
	let seq = counter?.seq ?? 1;
	const max = await maxExisting(kind, session);
	if (seq <= max) {
		seq = max + 1;
		await CoinflipCounterModel.updateOne(
			{ _id: kind },
			{ $set: { seq } },
			{ session }
		);
	}
	return seq;
}
