// GET /api/support/tickets?q: search inside the signed-in user's own tickets
// (subject, category, number), together with the status filter and the pages.
import { beforeAll, describe, expect, test } from "bun:test";

import { mongoose, SupportTicketModel, TICKET_STATUS } from "@hype/db";
import { Hono } from "hono";

import type { AppEnv } from "../../lib/http";
import { setupTestDb, testDbUrl } from "../../services/commerce/test-helpers";

// The server modules connect to DATABASE_URL on import.
process.env.DATABASE_URL = testDbUrl("routes");
process.env.JOBS_ENABLED = "false";
const { onError } = await import("../../lib/http");
const { ticketRoutes } = await import("./tickets");

setupTestDb("routes");

const app = new Hono<AppEnv>();
app.use(async (c, next) => {
	const id = c.req.header("x-test-user");
	c.set(
		"user",
		id
			? ({ id, name: "tester", role: "user" } as unknown as NonNullable<
					AppEnv["Variables"]["user"]
				>)
			: null
	);
	await next();
});
app.route("/api/support/tickets", ticketRoutes);
app.onError(onError);

interface TicketsBody {
	items: { number: number; subject: string }[];
	page: number;
	pages: number;
	total: number;
}

const me = new mongoose.Types.ObjectId();
const other = new mongoose.Types.ObjectId();

async function tickets(query: Record<string, string>) {
	const res = await app.request(
		`/api/support/tickets?${new URLSearchParams(query)}`,
		{ headers: { "x-test-user": String(me) } }
	);
	expect(res.status).toBe(200);
	return (await res.json()) as TicketsBody;
}

const numbers = (body: TicketsBody) => body.items.map((t) => t.number);

beforeAll(async () => {
	const { open, closed } = TICKET_STATUS;
	await SupportTicketModel.create([
		{
			category: "Store",
			number: 9101,
			status: open,
			subject: "Gems never arrived",
			userId: me,
		},
		{
			category: "Store",
			number: 9102,
			status: closed,
			subject: "Refund for my gems",
			userId: me,
		},
		{
			category: "Ban appeal",
			number: 9103,
			status: open,
			subject: "Banned by mistake",
			userId: me,
		},
		{
			category: "Bug report",
			number: 9104,
			status: closed,
			subject: "Map crash (a.k.a. [boom])",
			userId: me,
		},
		{
			category: "Store",
			number: 9105,
			status: open,
			subject: "Gems never arrived",
			userId: other,
		},
	]);
});

describe("GET /tickets?q", () => {
	test("without q every own ticket is listed as before", async () => {
		const body = await tickets({});
		expect(body.total).toBe(4);
		expect(numbers(body)).toEqual([9103, 9101, 9104, 9102]);
	});

	test("matches subject or category, only own tickets", async () => {
		expect(numbers(await tickets({ q: "GEMS" }))).toEqual([9101, 9102]);
		expect(numbers(await tickets({ q: "appeal" }))).toEqual([9103]);
		expect(numbers(await tickets({ q: "store refund" }))).toEqual([9102]);
	});

	test("matches the ticket number, # or not, part of it counts", async () => {
		expect(numbers(await tickets({ q: "#9104" }))).toEqual([9104]);
		expect(numbers(await tickets({ q: "910" }))).toEqual([
			9103, 9101, 9104, 9102,
		]);
		expect(numbers(await tickets({ q: "9105" }))).toEqual([]);
	});

	test("no match gives an empty page", async () => {
		const body = await tickets({ q: "teleporter" });
		expect(body.items).toEqual([]);
		expect(body.total).toBe(0);
		expect(body.pages).toBe(1);
	});

	test("combines with the status filter", async () => {
		expect(numbers(await tickets({ q: "gems", status: "open" }))).toEqual([
			9101,
		]);
		expect(numbers(await tickets({ q: "gems", status: "closed" }))).toEqual([
			9102,
		]);
	});

	test("pages through the matches", async () => {
		const first = await tickets({ limit: "1", page: "1", q: "store" });
		expect(first.total).toBe(2);
		expect(first.pages).toBe(2);
		expect(numbers(first)).toEqual([9101]);
		const second = await tickets({ limit: "1", page: "2", q: "store" });
		expect(numbers(second)).toEqual([9102]);
	});

	test("regex characters are plain text", async () => {
		expect(numbers(await tickets({ q: "(a.k.a." }))).toEqual([9104]);
		expect(numbers(await tickets({ q: "[boom]" }))).toEqual([9104]);
		const totals = await Promise.all(
			[".*", "gems|ban", "^map", "[0-9]+"].map(
				async (q) => (await tickets({ q })).total
			)
		);
		expect(totals.every((n) => n === 0)).toBe(true);
	});

	test("refuses an absurdly long q", async () => {
		const res = await app.request(`/api/support/tickets?q=${"a".repeat(501)}`, {
			headers: { "x-test-user": String(me) },
		});
		expect(res.status).toBe(400);
	});
});
