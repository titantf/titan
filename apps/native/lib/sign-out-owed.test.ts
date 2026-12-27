/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	createOwedSignOuts,
	endSessionOrOwe,
	signOutSettled,
} from "./sign-out-owed";

function memory(initial: string | null = null) {
	let value = initial;
	return {
		read: () => Promise.resolve(value),
		write: (next: string) => {
			value = next;
			return Promise.resolve();
		},
	};
}

/** A phone with a session of account A; `end` forgets it, then answers. */
function phone(answer: () => Promise<boolean>) {
	let cookie = "session=a";
	return {
		end: () => {
			cookie = "";
			return answer();
		},
		readCookie: () => Promise.resolve(cookie),
	};
}

describe("ending the session", () => {
	test("nothing is owed once the server ended it", async () => {
		const owed = createOwedSignOuts(memory());
		await endSessionOrOwe({ ...phone(() => Promise.resolve(true)), owed });
		expect(await owed.list()).toEqual([]);
	});

	test("offline: signed out without an error, and the server is told later", async () => {
		const owed = createOwedSignOuts(memory());
		await endSessionOrOwe({
			...phone(() => Promise.reject(new Error("Network request failed"))),
			owed,
		});
		expect(await owed.list()).toEqual(["session=a"]);
	});

	test("an error answer is owed too", async () => {
		const owed = createOwedSignOuts(memory());
		await endSessionOrOwe({ ...phone(() => Promise.resolve(false)), owed });
		expect(await owed.list()).toEqual(["session=a"]);
	});

	test("still signed in on this phone: the error is shown, nothing is owed", async () => {
		const owed = createOwedSignOuts(memory());
		await expect(
			endSessionOrOwe({
				end: () => Promise.reject(new Error("keychain")),
				owed,
				readCookie: () => Promise.resolve("session=a"),
			})
		).rejects.toThrow("keychain");
		expect(await owed.list()).toEqual([]);
	});
});

describe("owed sign-outs", () => {
	test("each is sent with its own cookie; a failed one stays", async () => {
		const owed = createOwedSignOuts(memory());
		await owed.add("session=a");
		await owed.add("session=b");
		const sent: string[] = [];
		await owed.finish((cookie) => {
			sent.push(cookie);
			return cookie === "session=a"
				? Promise.resolve(true)
				: Promise.reject(new Error("offline"));
		});
		expect(sent).toEqual(["session=a", "session=b"]);
		expect(await owed.list()).toEqual(["session=b"]);
	});

	test("two callers at once share one run", async () => {
		const owed = createOwedSignOuts(memory());
		await owed.add("session=a");
		let sent = 0;
		const send = () => {
			sent += 1;
			return Promise.resolve(true);
		};
		await Promise.all([owed.finish(send), owed.finish(send)]);
		expect(sent).toBe(1);
	});

	test("the same session is kept once, and the list stays short", async () => {
		const owed = createOwedSignOuts(memory());
		await owed.add("session=1");
		await owed.add("session=1");
		expect(await owed.list()).toHaveLength(1);
		for (const n of [2, 3, 4, 5, 6]) {
			// biome-ignore lint/performance/noAwaitInLoops: in this order
			await owed.add(`session=${n}`);
		}
		expect(await owed.list()).toHaveLength(5);
		expect(await owed.list()).not.toContain("session=1");
	});

	test("an unreadable store counts as empty", async () => {
		expect(await createOwedSignOuts(memory("{nope")).list()).toEqual([]);
	});

	test("only an answer that can change is tried again", () => {
		expect([200, 401, 404].every(signOutSettled)).toBe(true);
		expect([403, 408, 429, 500, 503].some(signOutSettled)).toBe(false);
	});
});
