// Text items and Chat Bubbles (owner seq 2119, 2286): the starter bubbles and
// one item of each text type in the catalogue, then the demo players take
// their free bubbles, buy text items, write their own text on the blank ones
// and equip everything, all through the API as each player.
import { itemEffectOf } from "@hype/contracts/item-effects";
import { StoreItemModel } from "@hype/db";

import {
	STARTER_BUBBLES,
	starterItemFields,
} from "../../../services/inventory/chat-bubbles";
import type { Seeder } from "../context";

/** One item per text type; "#RRGGBB|" items are blank (the owner writes). */
export const DEMO_TEXT_ITEMS = [
	{ fn: "#FFD700|»", name: "Golden Arrow", price: 250, type: "Prefix Divider" },
	{ fn: "#4BDEFF|", name: "Sky Title", price: 400, type: "Hud Title" },
	{
		fn: "#64E765|{name} has entered the arena",
		name: "Arena Entrance",
		price: 350,
		type: "Join Message",
	},
	{ fn: "#FFA600|", name: "Team Call", price: 350, type: "Join Team Message" },
	{
		fn: "#C8CBC2|{name} has left the building",
		name: "Exit Stage Left",
		price: 350,
		type: "Leave Message",
	},
	{
		fn: "#FF4040|Better luck next time.",
		name: "Sore Winner",
		price: 500,
		type: "Death Card",
	},
	{
		fn: "#40E0D0|WATCHING",
		name: "Watcher",
		price: 200,
		type: "Spectator Tag",
	},
	{ fn: "#8A45EE|GHOST", name: "Ghost Tag", price: 200, type: "Dead Tag" },
] as const;

/** Players that show the feature (the e2e `user` and `user2`, and one more). */
const PLAYERS = ["u06", "u07", "u12"];

/** The own text a player writes on each blank type. */
const OWN_TEXT: Record<string, string> = {
	"Hud Title": "Pyro Main",
	"Join Team Message": "{name} reporting for {team}",
};

export async function seedTextItems(s: Seeder): Promise<void> {
	for (const bubble of STARTER_BUBBLES) {
		const fields = starterItemFields(bubble);
		await StoreItemModel.updateOne(
			{ function: fields.function, type: fields.type },
			{ $set: fields },
			{ upsert: true }
		);
	}
	for (const item of DEMO_TEXT_ITEMS) {
		await StoreItemModel.updateOne(
			{ name: item.name, type: item.type },
			{
				$set: {
					description: "",
					function: item.fn,
					image: "",
					isGiftable: true,
					isMarketable: true,
					isTradable: true,
					name: item.name,
					price: item.price,
					quality: "Rare",
					type: item.type,
				},
			},
			{ upsert: true }
		);
	}
	const bubbles = await StoreItemModel.find(
		{ price: { $gt: 0 }, type: "Chat Bubble" },
		{ _id: 1 }
	)
		.sort({ _id: 1 })
		.lean();
	const texts = await StoreItemModel.find(
		{ name: { $in: DEMO_TEXT_ITEMS.map((i) => i.name) } },
		{ _id: 1, type: 1 }
	).lean();

	for (const key of PLAYERS) {
		const u = s.user(key);
		await s.attempt(u, "POST", "/inventory/chat-bubbles/starters");
		for (const [n, item] of [...texts, ...bubbles.slice(0, 4)].entries()) {
			await s.attempt(
				u,
				"POST",
				"/commerce/shop/buy",
				{ itemId: String(item._id) },
				{ key: `buy:${key}:text:${n}` }
			);
		}
		await equipAll(s, key);
	}
}

async function equipAll(s: Seeder, key: string): Promise<void> {
	const u = s.user(key);
	const page = await s.attempt<{ items: { id: string }[] }>(
		u,
		"GET",
		"/inventory/loadout/options?category=Chat%20Bubble"
	);
	const bubbleSlots = itemEffectOf("Chat Bubble")?.slots ?? [];
	for (const [i, row] of (page?.items ?? []).entries()) {
		const slot = bubbleSlots[i];
		if (!slot) {
			break;
		}
		await s.attempt(u, "PUT", `/inventory/loadout/0/${slot.slot}`, {
			inventoryId: row.id,
		});
	}
	for (const item of DEMO_TEXT_ITEMS) {
		const options = await s.attempt<{
			items: { id: string; type: string }[];
		}>(
			u,
			"GET",
			`/inventory/loadout/options?category=${encodeURIComponent(item.type)}`
		);
		const row = options?.items.find((r) => r.type === item.type);
		if (!row) {
			continue;
		}
		const own = OWN_TEXT[item.type];
		if (own) {
			await s.attempt(u, "PUT", `/inventory/items/${row.id}/text`, {
				text: own,
			});
		}
		const slot = itemEffectOf(item.type)?.slots[0]?.slot;
		if (slot) {
			await s.attempt(u, "PUT", `/inventory/loadout/0/${slot}`, {
				inventoryId: row.id,
			});
		}
	}
}
