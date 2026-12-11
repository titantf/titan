// Supply Store: six offers (two live exclusives with counted stock, one
// scheduled, one sold out, one instant, one with a 2 hour delivery) created
// by an admin through the staff API, and a few orders placed by players: on
// the way, arrived, a gift, a cancelled one.
import { StoreItemModel, SupplyOfferModel } from "@hype/db";

import type { Seeder, SeedUser } from "../context";

const HOUR = 3_600_000;
const inHours = (hours: number) =>
	new Date(Date.now() + hours * HOUR).toISOString();

interface OfferSeed {
	currency: "credits" | "gems";
	deliveryHours: number;
	endsAt: string | null;
	exclusive: boolean;
	items: [name: string, quantity: number][];
	perPlayerLimit: number | null;
	pitch: string;
	price: number;
	sort: number;
	startsAt?: string;
	stockTotal: number | null;
	title: string;
}

const OFFERS: OfferSeed[] = [
	{
		currency: "credits",
		deliveryHours: 6,
		endsAt: inHours(52),
		exclusive: true,
		items: [["Wonder Trail", 1]],
		perPlayerLimit: 1,
		pitch: "A Sacred trail, 100 made. Shipped from the Titan depot.",
		price: 450,
		sort: 1,
		stockTotal: 100,
		title: "Wonder Trail drop",
	},
	{
		currency: "gems",
		deliveryHours: 12,
		endsAt: inHours(120),
		exclusive: true,
		items: [
			["Lost Soul", 1],
			["Skull Charm", 2],
		],
		perPlayerLimit: 2,
		pitch: "One Lost Soul and two Skull Charms in a sealed crate.",
		price: 250,
		sort: 2,
		stockTotal: 25,
		title: "Reliquary crate",
	},
	{
		currency: "credits",
		deliveryHours: 24,
		endsAt: inHours(240),
		exclusive: true,
		items: [["Glitched Orb", 1]],
		perPlayerLimit: 1,
		pitch: "Corrupted goods. The crate opens in three days.",
		price: 600,
		sort: 3,
		startsAt: inHours(72),
		stockTotal: 50,
		title: "Glitched Orb cache",
	},
	{
		currency: "credits",
		deliveryHours: 4,
		endsAt: inHours(48),
		exclusive: true,
		items: [["Earbuds", 1]],
		perPlayerLimit: 1,
		pitch: "A reissue of the Earbuds. Two crates only.",
		price: 300,
		sort: 4,
		stockTotal: 2,
		title: "Earbuds reissue",
	},
	{
		currency: "credits",
		deliveryHours: 0,
		endsAt: null,
		exclusive: false,
		items: [
			["Sandvich", 3],
			["Bottle o' Bonk", 1],
		],
		perPlayerLimit: null,
		pitch: "Three Sandviches and a Bonk, handed over at the counter.",
		price: 120,
		sort: 5,
		stockTotal: null,
		title: "Field rations",
	},
	{
		currency: "credits",
		deliveryHours: 2,
		endsAt: null,
		exclusive: false,
		items: [
			["Kirby Trail", 1],
			["Battlefield Trail", 1],
		],
		perPlayerLimit: null,
		pitch: "Two trails in one parcel. Arrives two hours after you order.",
		price: 300,
		sort: 6,
		stockTotal: null,
		title: "Trail sampler",
	},
];

export async function seedSupply(s: Seeder): Promise<void> {
	const admin = s.user("u01");
	const names = [...new Set(OFFERS.flatMap((o) => o.items.map(([n]) => n)))];
	const catalog = await StoreItemModel.find({ name: { $in: names } })
		.select({ name: 1 })
		.lean<{ _id: unknown; name: string }[]>();
	const itemId = (name: string) => {
		const item = catalog.find((i) => i.name === name);
		if (!item) {
			throw new Error(`Missing catalogue item ${name}`);
		}
		return String(item._id);
	};

	const ids = new Map<string, string>();
	for (const { items, ...offer } of OFFERS) {
		// A re-run keeps the offers it already made.
		const existing = await SupplyOfferModel.findOne({ title: offer.title })
			.select({ _id: 1 })
			.lean();
		if (existing) {
			ids.set(offer.title, String(existing._id));
			continue;
		}
		const created = await s.attempt<{ id: string }>(
			admin,
			"POST",
			"/commerce/admin/supply/offers",
			{
				...offer,
				items: items.map(([name, quantity]) => ({
					itemId: itemId(name),
					quantity,
				})),
			},
			{ key: `supply:offer:${offer.title}` }
		);
		if (created) {
			ids.set(offer.title, created.id);
		}
	}

	const order = (
		buyer: SeedUser,
		title: string,
		recipient?: SeedUser,
		label = ""
	) => {
		const offer = OFFERS.find((o) => o.title === title);
		const id = ids.get(title);
		if (!(offer && id)) {
			return Promise.resolve(null);
		}
		return s.attempt<{ order: { id: string } }>(
			buyer,
			"POST",
			`/commerce/supply/offers/${id}/buy`,
			{
				currency: offer.currency,
				price: offer.price,
				recipientId: recipient?.id ?? null,
			},
			{ key: `supply:buy:${buyer.key}:${title}:${label}` }
		);
	};

	// On the way: a 6 hour drop, a 12 hour crate, a 2 hour parcel.
	await order(s.user("u06"), "Wonder Trail drop");
	await order(s.user("u06"), "Reliquary crate");
	await order(s.user("u07"), "Trail sampler");
	await order(s.user("u09"), "Wonder Trail drop");
	// Arrived at once.
	await order(s.user("u06"), "Field rations");
	await order(s.user("u11"), "Field rations");
	// The two Earbuds crates: sold out.
	await order(s.user("u08"), "Earbuds reissue");
	await order(s.user("u10"), "Earbuds reissue");
	// A gift on the way, and an order the buyer took back.
	await order(s.user("u07"), "Trail sampler", s.user("u08"), "gift");
	const regret = await order(s.user("u13"), "Trail sampler");
	if (regret) {
		await s.attempt(
			s.user("u13"),
			"POST",
			`/commerce/supply/orders/${regret.order.id}/cancel`,
			{}
		);
	}
}
