import { describe, expect, test } from "bun:test";

import {
	acceptRequestId,
	isValidRequestId,
	newRequestId,
	subRequestId,
} from "./request-id";

describe("request ids", () => {
	test("fresh ids are valid", () => {
		const id = newRequestId();
		expect(isValidRequestId(id)).toBe(true);
		expect(newRequestId()).not.toBe(id);
	});

	test("a valid client id is kept", () => {
		expect(acceptRequestId("web-1a2b3c4d")).toEqual({ id: "web-1a2b3c4d" });
	});

	test("missing, short, long or odd ids are replaced and the raw value kept", () => {
		expect(acceptRequestId(undefined).rejected).toBeUndefined();
		for (const bad of [
			"short",
			"x".repeat(65),
			"a b c d e f g h",
			"<script>alert(1)",
		]) {
			const res = acceptRequestId(bad);
			expect(res.id).not.toBe(bad);
			expect(isValidRequestId(res.id)).toBe(true);
			expect(res.rejected).toBe(bad.slice(0, 64));
		}
	});

	test("sub-request ids extend a valid parent and stay valid", () => {
		const parent = newRequestId();
		const child = subRequestId(parent);
		expect(child.startsWith(`${parent}.`)).toBe(true);
		expect(isValidRequestId(child)).toBe(true);
		expect(subRequestId(parent)).not.toBe(child);
		expect(subRequestId(null).includes(".")).toBe(false);
		expect(isValidRequestId(subRequestId("x".repeat(64)))).toBe(true);
	});
});
