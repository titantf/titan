/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { attemptFor } from "./kept-attempt";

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
