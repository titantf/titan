import { describe, expect, it } from "bun:test";
import { z } from "zod";

import { keyedShape } from "./common";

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
