import { describe, expect, test } from "bun:test";

import { ownerOrRoot } from "./owner-or-root";

const OWNER = "65a000000000000000000001";
const OTHER = "65a000000000000000000002";

describe("ownerOrRoot", () => {
	test("the owner opens their own page as its owner, root included", () => {
		for (const role of [undefined, null, "user", "mod", "admin", "root"]) {
			expect(ownerOrRoot({ id: OWNER, role }, OWNER)).toBe("owner");
		}
	});

	test("of the others only root gets in, and as root", () => {
		for (const role of [undefined, null, "", "user", "mod", "admin"]) {
			expect(ownerOrRoot({ id: OTHER, role }, OWNER)).toBeNull();
		}
		expect(ownerOrRoot({ id: OTHER, role: "root" }, OWNER)).toBe("root");
	});
});
