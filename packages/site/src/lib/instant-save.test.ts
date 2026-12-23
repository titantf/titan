/// <reference types="bun" />
// A change shows before its save has ended, and only a failed one goes back
// (#1533).
import { describe, expect, test } from "bun:test";
import { QueryClient } from "@tanstack/react-query";

import { showNow } from "./instant-save";

const KEY = ["list"];
const add = (word: string) => (data: unknown) => [...(data as string[]), word];
const setup = () => {
	const client = new QueryClient();
	client.setQueryData(KEY, ["a"]);
	return { client, now: () => client.getQueryData<string[]>(KEY) };
};

describe("showNow", () => {
	test("shows the change at once and keeps it once saved", () => {
		const { client, now } = setup();
		const end = showNow(client, KEY, add("b"));
		expect(now()).toEqual(["a", "b"]);
		end(add("b"));
		expect(now()).toEqual(["a", "b"]);
	});

	test("a failed save goes back", () => {
		const { client, now } = setup();
		showNow(client, KEY, add("b"))();
		expect(now()).toEqual(["a"]);
	});

	test("a failed save leaves a newer change on screen", () => {
		const { client, now } = setup();
		const first = showNow(client, KEY, add("b"));
		const second = showNow(client, KEY, add("c"));
		first();
		expect(now()).toEqual(["a", "c"]);
		second(add("c"));
		expect(now()).toEqual(["a", "c"]);
	});

	test("the server's answer replaces what was shown", () => {
		const { client, now } = setup();
		showNow(client, KEY, add("random"))(add("rolled"));
		expect(now()).toEqual(["a", "rolled"]);
	});

	test("data that is not loaded stays not loaded", () => {
		const client = new QueryClient();
		showNow(client, KEY, add("b"))(add("b"));
		expect(client.getQueryData(KEY)).toBeUndefined();
	});
});
