// /inventory, /wallet and /help: always a private reply, always the asker's
// own, and the help list follows the command definitions.
import { describe, expect, test } from "bun:test";

import { COMMAND_DEFINITIONS } from "../src/definitions";
import { ID } from "./fixtures";
import { bot, SITE } from "./game-bot";
import { inventory, STEAM_ID } from "./world-fixtures";

const links = (buttons: { label: string; url: string }[]) =>
	buttons.map(({ label, url }) => ({ label, url }));
const NOT_LINKED = { status: "not_linked" } as const;

describe("/inventory", () => {
	test("the asker's items, the most valuable first, only for the asker", async () => {
		const { calls, run } = bot();
		const res = await run("inventory", ID.bravo);
		expect(calls).toEqual([`inventory:${ID.bravo}`]);
		expect(res.private).toBe(true);
		expect(res.card?.private).toBe(true);
		expect(links(res.buttons)).toEqual([
			{ label: "Inventory", url: `${SITE}/u/${STEAM_ID}/inventory` },
		]);
		const [tiles, list] = res.card?.blocks ?? [];
		expect(tiles).toEqual({
			items: [
				{ label: "Items", value: "57" },
				{ currency: "credits", label: "Value", value: "$2,634.20" },
				{ label: "Held by games", value: "1" },
			],
			type: "tiles",
		});
		if (list?.type !== "rows") {
			throw new Error("no item rows");
		}
		expect(list.rows.every((r) => r.currency === "credits")).toBe(true);
		expect(list.rows.map((r) => [r.text, r.note, r.values])).toEqual([
			["Fixture Golden Pan", "Legendary, Level 42 Hat", ["$2,500.00"]],
			["Fixture Hat", "Rare", ["3×", "$15.00"]],
			["Фикстура pack", "Common", ["$0.50"]],
		]);
	});

	test("an empty inventory, and an account that is not linked", async () => {
		const empty = bot({
			inventory: () =>
				Promise.resolve(
					inventory({ held: 0, top: [], total: 0, valueCents: 0 })
				),
		});
		const res = await empty.run("inventory");
		expect(res.private).toBe(true);
		const [tiles, text] = res.card?.blocks ?? [];
		expect(tiles).toMatchObject({
			items: [{ value: "0" }, { value: "$0.00" }],
		});
		expect(text?.type).toBe("text");
		const unlinked = bot({ inventory: () => Promise.resolve(NOT_LINKED) });
		const none = await unlinked.run("inventory", ID.nobody);
		expect(none.private).toBe(true);
		expect(none.card).toBeUndefined();
		expect(none.content).toContain("no inventory to show");
	});
});

describe("/wallet", () => {
	test("every balance with its change over 24 hours, only for the asker", async () => {
		const { calls, run } = bot();
		const res = await run("wallet");
		expect(calls).toEqual([`wallet:${ID.alpha}`]);
		expect(res.private).toBe(true);
		expect(res.card?.private).toBe(true);
		expect(links(res.buttons)).toEqual([
			{ label: "Wallet", url: `${SITE}/bank` },
		]);
		const [list] = res.card?.blocks ?? [];
		if (list?.type !== "rows") {
			throw new Error("no wallet rows");
		}
		expect(list.rows).toEqual([
			{
				currency: "credits",
				note: "-$25.00 in 24 hours",
				text: "Credits",
				values: ["$1,234.50"],
			},
			{
				currency: "gems",
				note: "+40 in 24 hours",
				text: "Gems",
				values: ["340"],
			},
			{
				currency: "luckycoins",
				note: "No change in 24 hours",
				text: "Lucky coins",
				values: ["12"],
			},
			{
				currency: "tickets",
				note: "+3 in 24 hours",
				text: "Reward tickets",
				values: ["28"],
			},
		]);
	});

	test("an account that is not linked", async () => {
		const { run } = bot({ wallet: () => Promise.resolve(NOT_LINKED) });
		const res = await run("wallet", ID.nobody);
		expect(res.private).toBe(true);
		expect(res.content).toContain("no wallet to show");
	});
});

describe("/help", () => {
	test("lists every command, privately, with how to link", async () => {
		const { calls, run } = bot();
		const res = await run("help", ID.nobody);
		expect(calls).toEqual([]);
		expect(res.private).toBe(true);
		const text = res.embed?.description ?? "";
		for (const def of COMMAND_DEFINITIONS) {
			expect(text).toContain(`**/${def.name}** · ${def.description}`);
		}
		expect(text).toContain("Settings > Connections");
		expect(links(res.buttons)).toEqual([
			{ label: "Hype", url: `${SITE}/` },
			{ label: "Link my accounts", url: `${SITE}/settings/connections` },
		]);
	});
});
