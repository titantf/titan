/// <reference types="bun" />
// Freeing an item for a craft is one request: closing the page after it never
// leaves the item on in some presets and off in others.
import { afterEach, beforeEach, expect, test } from "bun:test";

import { ITEMS } from "./sample-blueprints";
import { own } from "./test-kit";
import { freeItem } from "./use-crafting";

const realFetch = globalThis.fetch;
let sent: string[] = [];

beforeEach(() => {
	sent = [];
	globalThis.fetch = ((url: string | URL | Request, init?: RequestInit) => {
		const { pathname } = new URL(
			url instanceof Request ? url.url : String(url),
			"https://titan.test"
		);
		sent.push(`${init?.method ?? "GET"} ${pathname}`);
		return Promise.resolve(Response.json({ cleared: 3 }));
	}) as unknown as typeof fetch;
});

afterEach(() => {
	globalThis.fetch = realFetch;
});

test("an equipped item comes off everywhere in one request", async () => {
	const weapon = own(ITEMS.blade, { equipped: true, single: true });
	const item = own(ITEMS.blade, { equipped: true });
	await freeItem({ item: weapon, lock: "equipped" });
	await freeItem({ item, lock: "equipped" });
	expect(sent).toEqual([
		`DELETE /api/inventory/loadout/items/${weapon.id}`,
		`DELETE /api/inventory/loadout/items/${item.id}`,
	]);
});

test("a heart comes off that copy", async () => {
	const item = own(ITEMS.blade, { favourite: true });
	await freeItem({ item, lock: "favourite" });
	expect(sent).toEqual([`POST /api/inventory/items/${item.id}/favourite`]);
});
