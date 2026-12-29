/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { ApiError } from "@/lib/api-client";

import { attemptFor, createKeptAttempt } from "./kept-attempt";

const counter = () => {
	let n = 0;
	return () => {
		n += 1;
		return `key-${n}`;
	};
};

describe("attemptFor", () => {
	test("the same thing sent again after a refresh is the same attempt", () => {
		const newKey = counter();
		const first = attemptFor(null, { name: "Frag night" }, newKey);
		const stored = JSON.parse(JSON.stringify(first));
		expect(attemptFor(stored, { name: "Frag night" }, newKey)).toEqual(first);
	});

	test("something else, or a finished attempt, gets a new key", () => {
		const newKey = counter();
		const first = attemptFor(null, { name: "Frag night" }, newKey);
		const other = attemptFor(first, { name: "Hot streak" }, newKey);
		expect(other.key).not.toBe(first.key);
		expect(attemptFor(null, { name: "Hot streak" }, newKey).key).not.toBe(
			other.key
		);
	});
});

describe("createKeptAttempt", () => {
	const memory = () => {
		const items = new Map<string, string>();
		return {
			getItem: (key: string) => items.get(key) ?? null,
			removeItem: (key: string) => {
				items.delete(key);
			},
			setItem: (key: string, value: string) => {
				items.set(key, value);
			},
		};
	};
	const lost = () => Promise.reject(new TypeError("Failed to fetch"));
	const answer = ({ idempotencyKey }: { idempotencyKey: string }) =>
		Promise.resolve(idempotencyKey);

	test("a lost answer keeps the key, also after a refresh", async () => {
		const newKey = counter();
		const storage = memory();
		const open = () => createKeptAttempt("order", newKey, () => storage);
		const page = open();
		await expect(page.send({ slots: "24" }, lost)).rejects.toThrow();
		await expect(open().send({ slots: "24" }, answer)).resolves.toBe("key-1");
		// It is placed: the same order again is a new one.
		await expect(open().send({ slots: "24" }, answer)).resolves.toBe("key-2");
	});

	test("something else, or a refusal, ends the attempt", async () => {
		const attempt = createKeptAttempt("order", counter(), memory);
		await expect(attempt.send({ slots: "24" }, lost)).rejects.toThrow();
		await expect(
			attempt.send({ slots: "32" }, () =>
				Promise.reject(new ApiError(422, "VALIDATION", "No"))
			)
		).rejects.toThrow();
		await expect(attempt.send({ slots: "32" }, answer)).resolves.toBe("key-3");
	});

	test("it works while storage is blocked", async () => {
		const attempt = createKeptAttempt("order", counter(), () => {
			throw new Error("blocked");
		});
		await expect(attempt.send({ slots: "24" }, lost)).rejects.toThrow();
		await expect(attempt.send({ slots: "24" }, answer)).resolves.toBe("key-1");
	});
});
