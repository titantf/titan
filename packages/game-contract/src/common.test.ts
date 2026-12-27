import { describe, expect, it } from "bun:test";
import { z } from "zod";

import {
	cleanString,
	cleanStyledText,
	cutText,
	keyedShape,
	styledText,
} from "./common";

describe("keyedShape", () => {
	it("puts the same schema under every key, in key order", () => {
		const schema = z.string().max(4);
		const shape = keyedShape(["b", "a", "c"] as const, schema);
		expect(Object.keys(shape)).toEqual(["b", "a", "c"]);
		expect(shape.a).toBe(schema);
		expect(shape.c).toBe(schema);
	});

	it("builds an object schema that requires every key", () => {
		const obj = z.object(keyedShape(["x", "y"] as const, z.boolean()));
		expect(obj.parse({ x: true, y: false })).toEqual({ x: true, y: false });
		expect(obj.safeParse({ x: true }).success).toBe(false);
	});

	it("is empty for no keys", () => {
		expect(keyedShape([], z.number())).toEqual({});
	});
});

describe("cutText", () => {
	it("never leaves half an emoji at the cut", () => {
		expect(cutText("ab😀cd", 2)).toBe("ab");
		expect(cutText("ab😀cd", 3)).toBe("ab");
		expect(cutText("ab😀cd", 4)).toBe("ab😀");
		expect(cutText("ab😀", 4)).toBe("ab😀");
		expect(cleanString(3).parse("ab😀cd")).toBe("ab");
		expect(cleanStyledText("ab😀cd", 3)).toBe("ab");
	});
});

describe("cleanStyledText (cross-server chat, #813)", () => {
	it("keeps the SayText2 colour codes with their hex digits", () => {
		const line = "\u0001\u0007B8383BName\u0008FFFFFF80 : hi";
		expect(cleanStyledText(line, 512)).toBe(line);
	});

	it("drops other control bytes and colour bytes without their digits", () => {
		expect(cleanStyledText("\u0003a\u0007zzb\u0008FFc\nd\u0000", 512)).toBe(
			"azzbFFcd"
		);
	});

	it("cuts to the limit and defaults to an empty string", () => {
		expect(cleanStyledText("x".repeat(20), 8)).toBe("xxxxxxxx");
		expect(styledText(8).parse(undefined)).toBe("");
	});
});
