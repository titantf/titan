/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { accountKey } from "./use-account-value";

const player = (id: string) => ({ user: { id } });

describe("where a browser keeps a value of one account", () => {
	test("each player and a signed-out visitor have their own", () => {
		const keys = [player("a"), player("b"), null].map((me) =>
			accountKey("draft", me)
		);
		expect(new Set(keys).size).toBe(3);
		expect(accountKey("draft", player("a"))).toBe(keys[0]);
	});

	test("there is none while the account is loading", () => {
		expect(accountKey("draft", undefined)).toBeNull();
	});
});
