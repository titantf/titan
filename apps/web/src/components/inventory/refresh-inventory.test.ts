/// <reference types="bun" />
// Selling an item from its window asked for that item three more times, and
// each time it was "not found" (#2199).
import { describe, expect, test } from "bun:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";

import {
	isHeldCopy,
	refreshInventory,
	whileOpening,
} from "./refresh-inventory";

const LIST = ["inventory", "list"];
const SOLD = ["inventory", "item", "sold"];
const UPGRADES = [...SOLD, "upgrades"];
const OTHER = ["inventory", "item", "other"];

/** A page that shows all four; `read` is what it asked for since it opened. */
function openPage() {
	const client = new QueryClient();
	const read: string[] = [];
	const stops = [LIST, SOLD, UPGRADES, OTHER].map((queryKey) => {
		client.setQueryData(queryKey, "shown");
		return new QueryObserver(client, {
			queryFn: () => {
				read.push(queryKey.join("/"));
				return "shown";
			},
			queryKey,
			staleTime: Number.POSITIVE_INFINITY,
		}).subscribe(() => undefined);
	});
	return {
		client,
		close: () => {
			for (const stop of stops) {
				stop();
			}
			client.clear();
		},
		read,
	};
}

describe("the inventory after a change", () => {
	test("an item that is gone is not read again, the rest is", async () => {
		const page = openPage();
		await refreshInventory(page.client, "sold");
		expect(page.read.sort()).toEqual([
			"inventory/item/other",
			"inventory/list",
		]);
		// Opened once more, it is read first.
		expect(page.client.getQueryState(SOLD)?.isInvalidated).toBe(true);
		expect(page.client.getQueryState(UPGRADES)?.isInvalidated).toBe(true);
		page.close();
	});

	test("a later refresh leaves it alone too, whoever asks", async () => {
		const page = openPage();
		await refreshInventory(page.client, "sold");
		page.read.length = 0;
		await refreshInventory(page.client);
		expect(page.read.sort()).toEqual([
			"inventory/item/other",
			"inventory/list",
		]);
		page.close();
	});

	test("the window's own reads stop, also for a refresh that names nothing", async () => {
		const client = new QueryClient();
		const read: string[] = [];
		const stops = ["used", "kept"].map((id) => {
			const queryKey = ["inventory", "item", id];
			client.setQueryData(queryKey, "shown");
			// As `useCopyReads` does it.
			return new QueryObserver(client, {
				enabled: () => !isHeldCopy(client, id),
				queryFn: () => {
					read.push(id);
					return "shown";
				},
				queryKey,
				staleTime: Number.POSITIVE_INFINITY,
			}).subscribe(() => undefined);
		});
		await refreshInventory(client, "used");
		await client.invalidateQueries({ queryKey: ["inventory"] });
		expect(read).toEqual(["kept", "kept"]);
		for (const stop of stops) {
			stop();
		}
		client.clear();
	});

	test("several copies can go at once, as with a stack of chests", async () => {
		const page = openPage();
		await refreshInventory(page.client, "sold", "other");
		expect(page.read).toEqual(["inventory/list"]);
		page.close();
	});

	test("an opened chest is left alone by every refresh, from the press on", async () => {
		const page = openPage();
		await whileOpening(
			page.client,
			["sold"],
			// The bulk jobs host hears of the end before the answer is here.
			() => refreshInventory(page.client),
			() => ["sold"]
		);
		await refreshInventory(page.client);
		expect(page.read.filter((key) => key.startsWith(SOLD.join("/")))).toEqual(
			[]
		);
		expect(page.read).toContain("inventory/item/other");
		expect(page.client.getQueryState(SOLD)?.isInvalidated).toBe(true);
		page.close();
	});

	test("a chest that was not opened is read again", async () => {
		const page = openPage();
		const press = (run: () => Promise<void>) =>
			whileOpening(page.client, ["sold"], run, () => []);
		await press(() => Promise.resolve());
		await refreshInventory(page.client);
		expect(page.read).toHaveLength(4);
		await expect(
			press(() => Promise.reject(new Error("offline")))
		).rejects.toThrow("offline");
		await refreshInventory(page.client);
		expect(page.read).toHaveLength(8);
		page.close();
	});

	test("without one, everything is read again", async () => {
		const page = openPage();
		await refreshInventory(page.client);
		expect(page.read).toHaveLength(4);
		page.close();
	});
});
