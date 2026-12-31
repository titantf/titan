/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { linkTarget } from "./link-target";

const [ann, bob] = [{ id: "ann" }, { id: "bob" }];

describe("the member an outside rule is linked to", () => {
	test("is the first one until somebody is picked", () => {
		expect(linkTarget([ann, bob], null)).toBe("ann");
		expect(linkTarget([ann, bob], "bob")).toBe("bob");
	});

	test("is never a member who left the list", () => {
		expect(linkTarget([bob], "ann")).toBe("bob");
		expect(linkTarget([], "ann")).toBe("");
	});

	test("the dialog shows and sends that member", () => {
		const view = readFileSync(
			join(import.meta.dir, "outside-rules.tsx"),
			"utf8"
		);
		expect(view).toContain("linkTarget(members, picked)");
		expect(view).not.toContain("useState(members[0]");
	});
});
