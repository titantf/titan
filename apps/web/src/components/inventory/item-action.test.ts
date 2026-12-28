/// <reference types="bun" />
// "Hold to sell for ..." sends the amount it shows, so the server can refuse
// to sell for less when the price dropped meanwhile (#3885).
import { afterEach, expect, test } from "bun:test";
import { QueryClient } from "@tanstack/react-query";

import { plainEnglish } from "@/i18n/translate";

import { runAction, runHeldAction } from "./item-action";
import { isHeldCopy } from "./refresh-inventory";
import type { InventoryRow } from "./types";

const ITEM: InventoryRow = {
	count: 1,
	description: "",
	favourite: false,
	function: "",
	id: "6b17c15cc0fdef37b62cd289",
	image: "",
	itemId: "6b17c15cc0fdef37b62cd290",
	legacyId: 7,
	limited: false,
	name: "Party Hat",
	price: 1000,
	quality: "Rare",
	sale: 0,
	serial: 1,
	type: "Collectable",
};

const realFetch = globalThis.fetch;

afterEach(() => {
	globalThis.fetch = realFetch;
});

test("a sale names the amount the button showed", async () => {
	const sent: unknown[] = [];
	globalThis.fetch = ((_url: string, init?: RequestInit) => {
		sent.push(JSON.parse(String(init?.body)));
		return Promise.resolve(Response.json({ payout: 600 }));
	}) as unknown as typeof fetch;
	const { credits } = await runAction("sell", ITEM, plainEnglish, 600);
	expect(sent).toEqual([{ expectedPayout: 600 }]);
	expect(credits).toBe(true);
});

// "New item" refreshed the page before the answer was here, and the used
// fragment was then "not found" (#2199).
test("a copy is left alone while its action runs, and free when refused", async () => {
	const client = new QueryClient();
	const during: boolean[] = [];
	const answer = (response: () => Response) => {
		globalThis.fetch = (() => {
			during.push(isHeldCopy(client, ITEM.id));
			return Promise.resolve(response());
		}) as unknown as typeof fetch;
	};
	answer(() => Response.json({ message: "You got a Party Hat." }));
	const { message } = await runHeldAction(
		client,
		"open-fragment",
		ITEM,
		plainEnglish
	);
	expect(message).toBe("You got a Party Hat.");
	answer(() => Response.json({ message: "Not now." }, { status: 409 }));
	await expect(
		runHeldAction(client, "use", ITEM, plainEnglish)
	).rejects.toThrow();
	expect(during).toEqual([true, true]);
	expect(isHeldCopy(client, ITEM.id)).toBe(false);
});
