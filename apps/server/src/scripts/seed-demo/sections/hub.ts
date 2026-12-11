// Exchange dashboard data: a ledger that reads like a month of play, one gift
// waiting in each direction, and metal orders waiting for staff.
//
// Every wallet change of the demo was written while seeding, so all ledger
// rows carry the same minute and the 30 day lines of /gems would be flat.
// This section spreads each account's existing rows over the last 30 days,
// in their original order (so every `balanceAfter` still follows from the
// row before it and the sums are untouched). Backdating has no API, hence the
// model; everything else goes through the routes.
import type { mongoose } from "@hype/db";
import { LedgerEntryModel } from "@hype/db";
import type { Seeder } from "../context";
import { daysAgo, rng } from "../context";

/** Oldest and newest age (days) a spread row gets. */
const OLDEST = 29.5;
const NEWEST = 0.08;

async function spreadLedger(s: Seeder): Promise<void> {
	const r = rng("hub-ledger");
	for (const u of s.all) {
		const rows = await LedgerEntryModel.find({ userId: u.id }, { _id: 1 })
			.sort({ createdAt: 1, _id: 1 })
			.lean<{ _id: mongoose.Types.ObjectId }[]>();
		if (rows.length < 2) {
			continue;
		}
		// Uneven gaps: some busy days, some quiet ones.
		const gaps = rows.map(() => 0.15 + r.next() ** 2);
		const total = gaps.reduce((sum, g) => sum + g, 0);
		let age = OLDEST;
		await LedgerEntryModel.collection.bulkWrite(
			rows.map((row, i) => {
				age -= ((gaps[i] ?? 0) / total) * (OLDEST - NEWEST);
				return {
					updateOne: {
						filter: { _id: row._id },
						update: { $set: { createdAt: daysAgo(Math.max(age, NEWEST)) } },
					},
				};
			})
		);
	}
}

export async function seedHub(s: Seeder): Promise<void> {
	await spreadLedger(s);

	const [walker, friend, other] = [s.user("u06"), s.user("u07"), s.user("u08")];
	// u06 lets anyone send gifts, so u07 needs no trade link: the offer waits
	// on u06's dashboard with Accept and Decline.
	await s.attempt(walker, "PUT", "/commerce/gift-setting", {
		openGifts: true,
	});
	await s.attempt(friend, "POST", "/market/trades", {
		message: "For carrying wave 6 last night. Thanks!",
		myCredits: 2.5,
		myGems: 25,
		partner: walker.id,
	});
	// u06 sends to u08 with u08's trade link: shown as "waiting to be accepted".
	const link = await s.attempt<{ partner: string; secret: string }>(
		other,
		"GET",
		"/market/trades/url"
	);
	if (link) {
		await s.attempt(walker, "POST", "/market/trades", {
			message: "Your share of the crate.",
			myGems: 40,
			partner: link.partner,
			secret: link.secret,
		});
	}

	// Metal orders waiting for staff (nothing is credited by placing them).
	await s.attempt(walker, "POST", "/commerce/exchange/metal", {
		refined: 5,
		want: "gems",
	});
	await s.attempt(s.user("u09"), "POST", "/commerce/exchange/metal", {
		refined: 8,
		want: "credits",
	});
}
