// Admin console consistency (admin-08): unique page titles in the nav, the
// staff audit log is not called "Server logs" (that is /admin/servers/logs),
// the staff role matrix the nav encodes for RCON and site alerts, and one
// denial behaviour for every admin page (no in-page "Forbidden" screens).
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { adminNavGroups } from "./admin-nav";

const IN_PAGE_DENIAL_RE = /<EmptyTitle>\s*(?:Forbidden|Staff only)\s*</u;

const items = adminNavGroups.flatMap((g) => g.items);
const byHref = (href: string) => items.find((i) => i.href === href);

describe("admin nav", () => {
	test("every entry has a unique title", () => {
		const titles = items.map((i) => i.title);
		expect(titles.length).toBe(new Set(titles).size);
	});

	test("the staff audit log is named for what it is", () => {
		expect(byHref("/admin/logs")?.title).toBe("Staff audit log");
	});

	test("RCON and site alerts are admin tools (docs/staff-roles.md)", () => {
		expect(byHref("/admin/servers/rcon")?.minRole).toBe("admin");
		expect(byHref("/admin/alerts")?.minRole).toBe("admin");
	});
});

function files(dir: string): string[] {
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		return statSync(path).isDirectory() ? files(path) : [path];
	});
}

describe("admin denials", () => {
	test("admin pages deny through requireAdminRole / StaffDenied (404), never an in-page Forbidden", () => {
		const root = join(import.meta.dir, "..");
		const sources = [
			...files(join(root, "app/(admin)")),
			...files(join(root, "components/servers/admin")),
			join(root, "components/support/staff-denied.tsx"),
		].filter((f) => f.endsWith(".tsx"));
		const offenders = sources.filter((f) =>
			IN_PAGE_DENIAL_RE.test(readFileSync(f, "utf8"))
		);
		expect(offenders).toEqual([]);
	});
});
