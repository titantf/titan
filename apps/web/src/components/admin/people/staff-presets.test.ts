/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	formatGrantFlags,
	ROLE_PRESETS,
	staffRightsName,
} from "./staff-presets";

const preset = (role: "admin" | "mod" | "root") =>
	formatGrantFlags(
		role,
		ROLE_PRESETS[role].letters,
		ROLE_PRESETS[role].immunity
	);

describe("staffRightsName", () => {
	test("each role's preset is the standard", () => {
		expect(staffRightsName(preset("admin"))).toBe("Standard admin rights");
		expect(staffRightsName(preset("mod"))).toBe("Standard moderator rights");
		expect(staffRightsName(preset("root"))).toBe("All rights");
	});

	test("Titan+ flags, and a moderator's own on an admin, do not count", () => {
		expect(staffRightsName("abcdefgjkort:80")).toBe("Standard admin rights");
		expect(staffRightsName("acdejkort:50")).toBe("Standard moderator rights");
	});

	test("more than the preset says how many", () => {
		expect(staffRightsName("abcdefgjkhm:80")).toBe(
			"Standard admin rights and 2 more"
		);
		expect(staffRightsName("acdefjko")).toBe(
			"Standard moderator rights and 1 more"
		);
	});

	test("less than the preset is custom", () => {
		expect(staffRightsName("abcfjkot:80")).toBe("Custom admin rights");
		expect(staffRightsName("co")).toBe("Custom moderator rights");
		expect(staffRightsName("ck")).toBe("Custom rights");
	});

	test("root wins, and no flags are no rights", () => {
		expect(staffRightsName("abz:100")).toBe("All rights");
		expect(staffRightsName(":80")).toBe("No game server rights");
		expect(staffRightsName(null)).toBe("No game server rights");
	});
});
