/// <reference types="bun" />

// The staff Items pages, their nav entry and the API routes they need ask
// for the same role: each page's lowest role (ITEM_PAGE_ROLES) is the role
// of the routes it reads and saves with, the page checks it on the server,
// and the nav entry shows to exactly that role.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { hasRole, ROLES } from "@hype/auth/role-rank";

import { adminNavGroups, visibleAdminNavGroups } from "@/config/admin-nav";

import {
	ADMIN_EDIT_NOTE,
	ADMIN_ITEM_FIELDS,
	ITEM_PAGE_ROLES,
	ITEMS_HREF,
	isObjectId,
	NEW_ITEM_HREF,
} from "./item-pages";

const WEB = join(import.meta.dir, "../../..");
const ROUTES = join(WEB, "../../server/src/routes/inventory");
const read = (path: string) => readFileSync(path, "utf8");
// A route starts a line with its method and opens with its path.
const ROUTE_START = /\n\t+\.(?<method>get|post|patch|put|delete)\(\s*"/u;
const ROUTE_ROLE = /requireRole\("(?<role>\w+)"\)/u;

/**
 * "METHOD /path" of every route in the two staff items route files, to the
 * role its requireRole asks for ("" when it has none).
 */
function routeRoles(): Map<string, string> {
	const source =
		read(join(ROUTES, "staff-items.ts")) +
		read(join(ROUTES, "staff-items-write.ts"));
	const parts = source.split(ROUTE_START);
	const roles = new Map<string, string>();
	for (let i = 1; i < parts.length; i += 2) {
		const rest = parts[i + 1] ?? "";
		const path = rest.slice(0, rest.indexOf('"'));
		const role = ROUTE_ROLE.exec(rest)?.[1] ?? "";
		roles.set(`${parts[i]?.toUpperCase()} ${path}`, role);
	}
	return roles;
}

/** The routes each page cannot work without. */
const PAGE_ROUTES = {
	create: ["POST /items", "POST /items/from-submission/:submissionId"],
	edit: ["GET /items/:id", "GET /items/meta", "PATCH /items/:id"],
	list: ["GET /items", "GET /items/meta"],
} as const;

const PAGE_FILES = {
	create: "app/(admin)/admin/items/new/page.tsx",
	edit: "app/(admin)/admin/items/[id]/page.tsx",
	list: "app/(admin)/admin/items/page.tsx",
} as const;

describe("item page roles", () => {
	const roles = routeRoles();

	test("every staff items route asks for a role", () => {
		expect(roles.size).toBeGreaterThanOrEqual(12);
		const open = [...roles].filter(([, role]) => role === "").map(([k]) => k);
		expect(open).toEqual([]);
	});

	for (const page of Object.keys(PAGE_ROUTES) as (keyof typeof PAGE_ROUTES)[]) {
		test(`${page}: the page role is the role of its routes`, () => {
			for (const key of PAGE_ROUTES[page]) {
				expect({ key, role: roles.get(key) }).toEqual({
					key,
					role: ITEM_PAGE_ROLES[page],
				});
			}
		});

		test(`${page}: the page checks that role on the server`, () => {
			const source = read(join(WEB, PAGE_FILES[page]));
			expect(source).toContain(`requireAdminRole(ITEM_PAGE_ROLES.${page},`);
			expect(source).not.toContain('"use client"');
		});
	}

	test("the editor and the list are open to admins, creating to the owner", () => {
		expect(ITEM_PAGE_ROLES).toEqual({
			create: "root",
			edit: "admin",
			list: "admin",
		});
	});
});

describe("Items nav entry", () => {
	const entry = adminNavGroups
		.flatMap((group) => group.items)
		.find((item) => item.href === ITEMS_HREF);
	const shows = (role: string) =>
		visibleAdminNavGroups(role)
			.flatMap((group) => group.items)
			.some((item) => item.href === ITEMS_HREF);

	test("exists, with the list page's role", () => {
		expect(entry?.minRole).toBe(ITEM_PAGE_ROLES.list);
	});

	test("shows to exactly the roles that may open the list", () => {
		for (const role of ROLES) {
			expect({ role, shows: shows(role) }).toEqual({
				role,
				shows: hasRole(role, ITEM_PAGE_ROLES.list),
			});
		}
		expect(shows("")).toBe(false);
	});

	test("New item has no entry of its own", () => {
		expect(
			adminNavGroups
				.flatMap((g) => g.items)
				.some((i) => i.href === NEW_ITEM_HREF)
		).toBe(false);
	});
});

describe("item page helpers", () => {
	test("isObjectId takes 24 hex digits only", () => {
		expect(isObjectId("6b17f0dec59824e99d12e44f")).toBe(true);
		expect(isObjectId("new")).toBe(false);
		expect(isObjectId("6b17f0dec59824e99d12e44")).toBe(false);
		expect(isObjectId(["6b17f0dec59824e99d12e44f"])).toBe(false);
	});

	test("admins edit the presentation fields only", () => {
		expect(ADMIN_ITEM_FIELDS).toContain("name");
		expect(ADMIN_ITEM_FIELDS).not.toContain("price");
		expect(ADMIN_ITEM_FIELDS).not.toContain("function");
		expect(ADMIN_EDIT_NOTE).toContain("name");
	});
});
