// HTTP tests for the Secret Santa chats: message length, the rate limit,
// reporting (once per member, a ticket that names nobody) and staff reading
// only a chat that was reported.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import { clearTestDatabase, SERVER_TEST_DB_URL } from "../testing/db";
// Type-only: erased, so the harness loads after the environment is set.
import type { TestUser } from "./secret-santa/test-harness";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { mongoose } = await import("@hype/db");
const { call, inOrder, makeUser, matchedTrio, santa, traceOf } = await import(
	"./secret-santa/test-harness"
);

beforeAll(async () => {
	await mongoose.connection.asPromise();
}, 60_000);
beforeEach(async () => {
	await clearTestDatabase();
});
afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

/** No id, SteamID, name or avatar of `of` anywhere in `text`. */
const expectNoTrace = (text: string, of: TestUser) =>
	expect(traceOf(text, of)).toEqual([]);

describe("chat", () => {
	test("length, rate limit, report once, staff read only what was reported", async () => {
		const { giver, recipient, third } = await matchedTrio();
		const mod = await makeUser("mod");
		const state = await santa("GET", "/state", giver);
		const thread = state.json.viewer.threads.find(
			(t: { role: string }) => t.role === "santa"
		);
		const path = `/threads/${thread.id}`;
		const post = (text: string, user = giver) =>
			santa("POST", `${path}/messages`, user, { body: { text } });
		expect((await post("x".repeat(501))).status).toBe(400);
		expect((await post("   ")).status).toBe(400);
		expect((await santa("GET", `/admin${path}`, mod)).json.error.code).toBe(
			"THREAD_NOT_REPORTED"
		);
		const statuses: number[] = [];
		await inOrder(
			Array.from({ length: 12 }, (_, i) => i),
			async (i) => {
				statuses.push((await post(`message ${i}`)).status);
			}
		);
		expect(statuses.filter((s) => s === 201).length).toBeLessThanOrEqual(10);
		expect(statuses.filter((s) => s === 201).length).toBeGreaterThanOrEqual(8);
		expect(statuses.at(-1)).toBe(429);

		expect(
			(
				await santa("POST", `${path}/report`, third, {
					body: { reason: "not mine" },
				})
			).status
		).toBe(404);
		expect(
			(
				await santa("POST", `${path}/report`, recipient, {
					body: { reason: "x" },
				})
			).status
		).toBe(400);
		const report = await santa("POST", `${path}/report`, recipient, {
			body: { reason: "Rude messages from my Santa" },
		});
		expect(report.status).toBe(201);
		expect(report.json.number).toBeGreaterThan(0);
		expectNoTrace(report.text, giver);
		const twice = await santa("POST", `${path}/report`, recipient, {
			body: { reason: "Rude messages again" },
		});
		expect(twice.json.error.code).toBe("ALREADY_REPORTED");
		// The reporter's own ticket names nobody.
		const ticket = await call(
			"GET",
			`/support/tickets/${report.json.number}`,
			recipient
		);
		expectNoTrace(ticket.text, giver);
		const staff = await santa("GET", `/admin${path}`, mod);
		expect(staff.status).toBe(200);
		expect(staff.json.santa).toBe(giver.name);
		expect(staff.json.recipient).toBe(recipient.name);
		expect(staff.json.items.length).toBeGreaterThanOrEqual(8);
		expect((await santa("GET", `/admin${path}`, recipient)).status).toBe(403);
	});
});
