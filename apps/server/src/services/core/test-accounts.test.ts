// The setting that names the two test accounts (#535): anything but exactly two
// different ids lets nobody in.
import { afterEach, describe, expect, test } from "bun:test";

import {
	isTestAccount,
	parseTestAccounts,
	setTestAccountsForTests,
	testersFor,
} from "./test-accounts";

const ONE = "0123456789abcdef01234567";
const TWO = "89abcdef0123456789abcdef";
const THREE = "aaaaaaaaaaaaaaaaaaaaaaaa";

afterEach(() => setTestAccountsForTests(""));

describe("the test accounts", () => {
	test("two ids, spaces and capitals do not matter", () => {
		expect(parseTestAccounts(`${ONE},${TWO}`)).toEqual([ONE, TWO]);
		expect(parseTestAccounts(` ${ONE.toUpperCase()} , ${TWO} `)).toEqual([
			ONE,
			TWO,
		]);
	});

	test("anything else is nobody", () => {
		for (const setting of [
			undefined,
			"",
			",",
			ONE,
			`${ONE},`,
			`${ONE},${ONE}`,
			`${ONE},${TWO},${THREE}`,
			`${ONE},${TWO.slice(1)}`,
			`${ONE};${TWO}`,
			"*,*",
		]) {
			expect(parseTestAccounts(setting)).toEqual([]);
		}
	});

	test("nobody is on the list by default, and only the two when it is set", () => {
		expect(isTestAccount(ONE)).toBe(false);
		setTestAccountsForTests(`${ONE},${TWO}`);
		expect([ONE, TWO, THREE, "", null, undefined].map(isTestAccount)).toEqual([
			true,
			true,
			false,
			false,
			false,
			false,
		]);
		expect(testersFor(TWO)).toEqual([ONE, TWO]);
		expect(testersFor(THREE)).toEqual([]);
		expect(testersFor(null)).toEqual([]);
	});
});
