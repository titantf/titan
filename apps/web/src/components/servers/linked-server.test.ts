/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { deadLink, linkedServer, withoutJoin } from "./linked-server";
import { server } from "./server-fixtures";

describe("a join link", () => {
	const ours = server(1);

	test("opens a server of the list, nothing else", () => {
		expect(linkedServer([server(2), ours], ours.address)).toBe(ours);
		expect(linkedServer([ours], "203.0.113.99:27015")).toBeNull();
		expect(linkedServer([ours], "")).toBeNull();
	});

	test("finds the server by its numbers and in capitals too", () => {
		const named = server(3, {
			connectUrl: "steam://connect/203.0.113.7:27015",
		});
		expect(linkedServer([ours, named], "203.0.113.7:27015")).toBe(named);
		expect(linkedServer([ours], ours.address.toUpperCase())).toBe(ours);
	});

	test("says why it opens no game", () => {
		expect(deadLink(null, true)?.title).toBe(
			"This link leads to a server we no longer have"
		);
		const down = server(4, { alias: "Fixture", offline: true });
		expect(deadLink(down, true)?.title).toBe(
			"Fixture is not answering right now"
		);
	});

	test("opens the game on a server that is up, full or not known", () => {
		expect(deadLink(ours, true)).toBeNull();
		expect(deadLink(server(5, { people: 24 }), true)).toBeNull();
		expect(deadLink(server(6, { offline: true }), false)).toBeNull();
	});

	test("goes out of the address, the rest stays", () => {
		expect(
			withoutJoin("https://titan.tf/servers?connect=a%3A1&playlist=x#list")
		).toBe("/servers?playlist=x#list");
		expect(withoutJoin("https://titan.tf/servers?connect=a%3A1")).toBe(
			"/servers"
		);
	});
});
