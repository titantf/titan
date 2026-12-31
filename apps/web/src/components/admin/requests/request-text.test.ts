/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { emptyRequests } from "./request-text";

const ORDERS = { empty: "Orders show up here.", noun: "orders", one: "order" };

describe("an empty request list", () => {
	test("a search in the open ones goes on in every status", () => {
		const { action, hint } = emptyRequests(ORDERS, {
			q: "hat",
			status: "open",
		});
		expect(action?.patch).toEqual({ status: "all" });
		expect(hint).toBe("It may be closed or have another status.");
	});

	test("nothing open, and nothing at all", () => {
		expect(emptyRequests(ORDERS, { q: undefined, status: "open" })).toEqual({
			hint: ORDERS.empty,
			title: "No open orders",
		});
		expect(emptyRequests(ORDERS, { q: undefined, status: "all" })).toEqual({
			hint: ORDERS.empty,
			title: "No orders yet",
		});
	});

	test("a search or a status with nothing in it shows all again", () => {
		const all = { q: "", status: "all" };
		expect(
			emptyRequests(ORDERS, { q: "hat", status: "all" }).action?.patch
		).toEqual(all);
		expect(
			emptyRequests(ORDERS, { q: undefined, status: "closed" }).action?.patch
		).toEqual(all);
	});
});
