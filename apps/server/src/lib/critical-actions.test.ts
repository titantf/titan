// Every staff mutation of the route table has a decided class (#484,
// ./critical-actions.ts): always, critical (named in an area) or routine. A
// new staff route fails here until it is put in one of the lists, and an
// entry whose route is gone fails too.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { clearTestDatabase, resetTestDatabase } from "../testing/db";
import { loadTestApp } from "../testing/test-app";

const { app } = await loadTestApp();
const { mongoose } = await import("@hype/db");
const { enableAllFlags, fullSpec } = await import("../authz/surface");
const {
	ALWAYS_ASK,
	actionClassOf,
	areaCovers,
	CRITICAL_AREAS,
	CRITICAL_READS,
	ROUTINE,
} = await import("./critical-actions");

const MUTATING = new Set(["DELETE", "PATCH", "POST", "PUT"]);
const STAFF = new Set(["mod", "admin", "root"]);
const PARAM = /\/:(\w+)(\{[^}]*\})?\??/g;
/** The second step itself: open while the gate is closed, asks on its own. */
const TWO_STEP = "/api/core/two-step";

const AREAS = Object.values(CRITICAL_AREAS).flat();
const inArea = (route: string) => AREAS.some((area) => areaCovers(area, route));

let staffRoutes: string[] = [];
let staffMutations: string[] = [];

beforeAll(async () => {
	await resetTestDatabase();
	await enableAllFlags();
	const spec = fullSpec(app);
	const found = new Set<string>();
	for (const { method, path } of app.routes) {
		const role =
			spec.paths[path.replace(PARAM, "/{$1}")]?.[method.toLowerCase()]?.[
				"x-required-role"
			];
		if (role && STAFF.has(role) && !path.startsWith(TWO_STEP)) {
			found.add(`${method} ${path}`);
		}
	}
	staffRoutes = [...found].sort();
	staffMutations = staffRoutes.filter((route) =>
		MUTATING.has(route.split(" ")[0] ?? "")
	);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("critical staff actions", () => {
	test("the route table is found", () => {
		expect(staffMutations.length).toBeGreaterThan(100);
	});

	test("every staff mutation is decided", () => {
		const undecided = staffMutations.filter(
			(route) => !(ALWAYS_ASK.has(route) || ROUTINE.has(route) || inArea(route))
		);
		expect(undecided).toEqual([]);
	});

	test("no entry is stale", () => {
		const known = new Set(staffRoutes);
		const stale = [...ALWAYS_ASK, ...ROUTINE, ...CRITICAL_READS].filter(
			(route) => !known.has(route)
		);
		const staleAreas = AREAS.filter(
			(area) => !staffMutations.some((route) => areaCovers(area, route))
		);
		expect({ stale, staleAreas }).toEqual({ stale: [], staleAreas: [] });
	});

	test("an entry is in one list only", () => {
		expect([...ALWAYS_ASK].filter((route) => ROUTINE.has(route))).toEqual([]);
	});

	test("classes", () => {
		const classOf = (route: string) => {
			const [method = "", path = ""] = route.split(" ");
			return actionClassOf(method, path);
		};
		expect(classOf("PUT /api/admin/staff/:id")).toBe("always");
		expect(classOf("POST /api/admin/staff/:id/two-step/reset")).toBe("always");
		expect(classOf("POST /api/admin/users/:id/balance")).toBe("critical");
		expect(classOf("PATCH /api/admin/event-dates/:key")).toBe("critical");
		expect(classOf("POST /api/admin/users/:id/ban")).toBe("routine");
		expect(classOf("GET /api/admin/staff")).toBe("routine");
		expect(classOf("HEAD /api/legends/admin/ledger/:slot")).toBe("critical");
		// A route nobody listed asks; so does one without a pattern.
		expect(classOf("POST /api/admin/brand-new")).toBe("critical");
		expect(actionClassOf("POST", null)).toBe("critical");
	});
});
