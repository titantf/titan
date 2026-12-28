/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { linkedServer, withoutJoin } from "./linked-server";
import { server } from "./server-fixtures";

describe("a join link", () => {
	const ours = server(1);

	test("opens a server of the list, nothing else", () => {
		expect(linkedServer([server(2), ours], ours.address)).toBe(ours);
		expect(linkedServer([ours], "203.0.113.99:27015")).toBeNull();
		expect(linkedServer([ours], "")).toBeNull();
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
