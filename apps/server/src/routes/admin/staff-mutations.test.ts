// Route-table guards for staff mutations (admin-07): every session-authed
// staff mutation (x-required-role mod/admin/root) requires an Idempotency-Key,
// so a retry after a lost response replays instead of acting twice (or
// reporting a false error). Generated from the live OpenAPI document.
import { afterAll, describe, expect, test } from "bun:test";
import { clearTestDatabase, SERVER_TEST_DB_URL } from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { createApp } = await import("../../app");
const { mongoose } = await import("@hype/db");

afterAll(async () => {
	await mongoose.connection.asPromise();
	// Let the models' index builds finish, or they recreate the database.
	await Promise.all(
		Object.values(mongoose.models).map((m) => m.init().catch(() => undefined))
	);
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

interface Param {
	in: string;
	name: string;
	required?: boolean;
}
interface Operation {
	parameters?: Param[];
	security?: Record<string, unknown>[];
	"x-required-role"?: string;
}

const MUTATIONS = new Set(["post", "put", "patch", "delete"]);
const STAFF = new Set(["mod", "admin", "root"]);

/**
 * Staff mutations that may run without a key, with the reason. Keep empty
 * unless the endpoint is called by something that can not send one.
 */
const NO_KEY_REVIEWED: Record<string, string> = {
	// Read-only render; replaying it is harmless and it writes nothing.
	"POST /api/admin/preview": "read-only Markdown render (no side effects)",
	// Also the external cron's entry point (Bearer JOBS_SECRET); job runs are
	// idempotent per schedule slot (JobRun lock).
	"POST /api/jobs/{name}/run": "machine-callable; jobs are idempotent",
};

async function staffMutations() {
	const res = await createApp().request("/api/openapi.json");
	expect(res.status).toBe(200);
	const spec = (await res.json()) as {
		paths: Record<string, Record<string, Operation>>;
	};
	const out: { key: string; op: Operation }[] = [];
	for (const [path, methods] of Object.entries(spec.paths)) {
		for (const [method, op] of Object.entries(methods)) {
			if (!MUTATIONS.has(method)) {
				continue;
			}
			const role = op["x-required-role"];
			const session = (op.security ?? []).some((s) => "session" in s);
			if (role && STAFF.has(role) && session) {
				out.push({ key: `${method.toUpperCase()} ${path}`, op });
			}
		}
	}
	return out;
}

describe("staff mutations", () => {
	test("every session-authed staff mutation requires an Idempotency-Key", async () => {
		const ops = await staffMutations();
		expect(ops.length).toBeGreaterThan(50);
		const missing = ops
			.filter(({ key, op }) => {
				if (key in NO_KEY_REVIEWED) {
					return false;
				}
				const header = (op.parameters ?? []).find(
					(p) => p.in === "header" && p.name === "Idempotency-Key"
				);
				return !header?.required;
			})
			.map(({ key }) => key)
			.sort();
		expect(missing).toEqual([]);
	});
});
