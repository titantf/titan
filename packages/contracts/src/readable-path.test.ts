import { describe, expect, test } from "bun:test";

import { readablePath } from "./readable-path";

describe("readablePath", () => {
	test("leaves a path that can be read alone", () => {
		for (const path of ["/", "/docs/help", "/docs/%20", "/maps/caf%C3%A9"]) {
			expect(readablePath(path)).toBeNull();
		}
	});

	test("replaces a percent code that is no text", () => {
		expect(readablePath("/docs/%E0")).toBe("/docs/%EF%BF%BD");
		expect(readablePath("/maps/x%ff/votes")).toBe("/maps/x%EF%BF%BD/votes");
	});

	test("replaces a cut code and keeps the good ones", () => {
		expect(readablePath("/docs/%2")).toBe("/docs/%EF%BF%BD2");
		expect(readablePath("/docs/%")).toBe("/docs/%EF%BF%BD");
		expect(readablePath("/caf%C3%A9/%E0")).toBe("/caf%C3%A9/%EF%BF%BD");
	});

	test("the result can always be read and stays on this site", () => {
		for (const path of ["/%E0%", "/%%E0", "/%C3%/%A9", "//evil.example/%E0"]) {
			const to = readablePath(path) ?? "";
			expect(() => decodeURIComponent(to)).not.toThrow();
			expect(new URL(to, "https://titan.tf").host).toBe("titan.tf");
		}
	});
});
