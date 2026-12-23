/// <reference types="bun" />
import { expect, test } from "bun:test";

import { consoleName } from "./console-name";

test("the console is named after the staff role", () => {
	expect(consoleName("root")).toBe("Owner Console");
	expect(consoleName("admin")).toBe("Admin Console");
	expect(consoleName("mod")).toBe("Moderator Console");
});

test("the highest of several roles names it", () => {
	expect(consoleName("user,admin")).toBe("Admin Console");
});
