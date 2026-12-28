/// <reference types="bun" />
// An extra whose file does not load leaves the page alone (#3456).
import { afterEach, describe, expect, test } from "bun:test";

import { optionalPart, setGoWithout } from "@/lib/optional-part";
import { goWithoutPart } from "./missing-part";

const Part = () => "part";
const Without = () => "without";
const missingFile = () =>
	Object.assign(new Error("Failed to load chunk /a.js from module 1"), {
		name: "ChunkLoadError",
	});

afterEach(() => setGoWithout(() => false));

describe("goWithoutPart", () => {
	test("reports a missing file when the page was not reloaded for it", () => {
		const reported: Error[] = [];
		const report = (sent: Error) => reported.push(sent);
		const error = missingFile();
		expect(goWithoutPart(error, { reload: () => true, report })).toBe(true);
		expect(reported).toEqual([]);
		expect(goWithoutPart(error, { reload: () => false, report })).toBe(true);
		expect(reported).toEqual([error]);
	});

	test("leaves a bug in the part to the error screen", () => {
		const report = () => {
			throw new Error("not reported here");
		};
		expect(goWithoutPart(new Error("x is undefined"), { report })).toBe(false);
	});
});

describe("optionalPart", () => {
	test("draws the part, or its stand-in when the file is missing", async () => {
		setGoWithout((error) => goWithoutPart(error, { reload: () => true }));
		expect(await optionalPart(Promise.resolve(Part), Without)).toBe(Part);
		expect(
			await optionalPart(Promise.reject<typeof Part>(missingFile()), Without)
		).toBe(Without);
	});

	test("draws nothing without a stand-in", async () => {
		setGoWithout(() => true);
		const Drawn = await optionalPart(
			Promise.reject<() => string | null>(missingFile())
		);
		expect(Drawn()).toBeNull();
	});

	test("throws on what the app does not go without", async () => {
		const error = missingFile();
		await expect(optionalPart(Promise.reject<typeof Part>(error))).rejects.toBe(
			error
		);
	});
});
