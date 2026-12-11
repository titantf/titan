// Issue text of a failed payload parse (./event-checks.ts#formatIssues), used
// for INVALID_PAYLOAD and malformed envelopes alike.
import { describe, expect, test } from "bun:test";

import { z } from "zod";

import { formatIssues } from "./event-checks";

describe("formatIssues", () => {
	test("joins the first three issues as path: message", () => {
		const parsed = z
			.object({ a: z.number(), b: z.string(), c: z.boolean(), d: z.number() })
			.safeParse({ nested: true });
		expect(parsed.success).toBe(false);
		const text = formatIssues((parsed as { error: z.ZodError }).error);
		expect(text.split("; ")).toHaveLength(3);
		expect(text.startsWith("a: ")).toBe(true);
		expect(text).not.toContain("d: ");
	});
});
