import { expect, test } from "bun:test";

import {
	addMissing,
	arrayMethods,
	promiseMethods,
	stringMethods,
	urlMethods,
} from "./old-browser";

const LIST = [3, 10, 2];
const byNumber = (a: unknown, b: unknown) => Number(a) - Number(b);

test("the list functions answer like the browser's own and leave the list as it was", () => {
	const { toReversed, toSorted, toSpliced } = arrayMethods;
	expect(toSorted.call(LIST, byNumber)).toEqual(LIST.toSorted(byNumber));
	// Without a rule a browser sorts as text.
	expect(toSorted.call(LIST)).toEqual([10, 2, 3]);
	expect(toReversed.call(LIST)).toEqual(LIST.toReversed());
	expect(toSpliced.call(LIST, 1, 1, 7, 8)).toEqual(LIST.toSpliced(1, 1, 7, 8));
	expect(LIST).toEqual([3, 10, 2]);
});

test("half an emoji is not well formed, a whole one is", () => {
	const { isWellFormed } = stringMethods;
	for (const text of ["", "titan", "🔥", "a🔥b"]) {
		expect(isWellFormed.call(text)).toBe(true);
	}
	for (const text of ["🔥".slice(0, 1), `a${"🔥".slice(1)}`]) {
		expect(isWellFormed.call(text)).toBe(false);
	}
});

test("a promise can be settled from outside", async () => {
	const { promise, resolve } = promiseMethods.withResolvers();
	(resolve as (value: string) => void)("done");
	expect(await promise).toBe("done");
	const refused = promiseMethods.withResolvers();
	(refused.reject as (reason: Error) => void)(new Error("no"));
	await expect(refused.promise).rejects.toThrow("no");
});

test("an address is checked like the browser does", () => {
	const { canParse } = urlMethods;
	for (const [address, base] of [
		["https://titan.tf/forum"],
		["/forum", "https://titan.tf"],
		["/forum"],
		["https://"],
	] as [string, string?][]) {
		expect(canParse(address, base)).toBe(URL.canParse(address, base));
	}
});

test("only what is missing is added, and a loop over the target does not see it", () => {
	const own = () => "own";
	const target = { toSorted: own };
	addMissing(target, arrayMethods);
	expect(target.toSorted).toBe(own);
	expect("toReversed" in target).toBe(true);
	expect(Object.keys(target)).toEqual(["toSorted"]);
});
