// HTTP-level checks of /api/support/*: Idempotency-Key replay and concurrency on
// every retry-sensitive mutation, and the cursor/page list shapes.
// bun test apps/server/src/services/support  (local replica set, throwaway db)
import {
	afterAll,
	beforeAll,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { createHmac } from "node:crypto";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

const DB_URL = SERVER_TEST_DB_URL;
process.env.DATABASE_URL = DB_URL;
process.env.JOBS_ENABLED = "false";

const {
	IdempotencyRecordModel,
	mongoose,
	StartupInvoiceModel,
	StartupOrderModel,
	SupportReplyModel,
	SupportReportModel,
	SupportTicketModel,
	UserModel,
} = await import("@hype/db");
const { createApp } = await import("../../app");
const { auth } = await import("../../services");
const { ENV } = await import("../../env.server");
const { STARTUP_REGIONS } = await import("./constants");
const { TICKET_CATEGORIES } = await import("./categories");

setDefaultTimeout(60_000);

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;

interface TestUser {
	cookie: string;
	id: string;
}

let seq = 0;
async function makeUser(role = "user"): Promise<TestUser> {
	seq += 1;
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `765611980${String(seq).padStart(8, "0")}@steam.invalid`,
			emailVerified: false,
			name: `${role}-${seq}`,
			role,
		},
		{ method: "admin" }
	);
	const session = await ctx.internalAdapter.createSession(user.id);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return {
		cookie: `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
		id: user.id,
	};
}

const call = (
	method: string,
	path: string,
	{ body, user, key }: { body?: unknown; user: TestUser; key?: string | null }
) => {
	const headers: Record<string, string> = {
		cookie: user.cookie,
		origin: ORIGIN,
	};
	if (body !== undefined) {
		headers["content-type"] = "application/json";
	}
	if (key) {
		headers["idempotency-key"] = key;
	}
	return app.request(path, {
		body: body === undefined ? undefined : JSON.stringify(body),
		headers,
		method,
	});
};

// biome-ignore lint/suspicious/noExplicitAny: the test reads loose fields of a JSON reply; typing them adds nothing
const json = async (res: Response): Promise<any> => await res.json();

const ticketBody = (subject = "Help me") => ({
	category: TICKET_CATEGORIES[0],
	message: "Something is broken.",
	subject,
});

const orderBody = {
	files: "sourcemod, maps",
	gamemode: "Trade",
	plan: "Monthly",
	region: STARTUP_REGIONS[0],
	slots: 24,
};

beforeAll(async () => {
	await resetTestDatabase();
	await Promise.all(
		[
			IdempotencyRecordModel,
			StartupInvoiceModel,
			StartupOrderModel,
			SupportTicketModel,
			UserModel,
		].map((m) => m.init())
	);
}, 120_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("tickets", () => {
	test("create requires an Idempotency-Key", async () => {
		const user = await makeUser();
		const res = await call("POST", "/api/support/tickets", {
			body: ticketBody(),
			user,
		});
		expect(res.status).toBe(400);
		expect((await json(res)).error.code).toBe("IDEMPOTENCY_KEY_REQUIRED");
		expect(await SupportTicketModel.countDocuments({ userId: user.id })).toBe(
			0
		);
	});

	test("an exact retry replays the first ticket instead of opening another", async () => {
		const user = await makeUser();
		const key = crypto.randomUUID();
		const first = await call("POST", "/api/support/tickets", {
			body: ticketBody(),
			key,
			user,
		});
		expect(first.status).toBe(201);
		const second = await call("POST", "/api/support/tickets", {
			body: ticketBody(),
			key,
			user,
		});
		expect(second.status).toBe(201);
		expect(second.headers.get("idempotent-replayed")).toBe("true");
		expect(await json(second)).toEqual(await json(first));
		expect(await SupportTicketModel.countDocuments({ userId: user.id })).toBe(
			1
		);

		const reused = await call("POST", "/api/support/tickets", {
			body: ticketBody("Another subject"),
			key,
			user,
		});
		expect(reused.status).toBe(409);
		expect((await json(reused)).error.code).toBe("IDEMPOTENCY_KEY_REUSED");
	});

	test("concurrent duplicates with one key open exactly one ticket", async () => {
		const user = await makeUser();
		const key = crypto.randomUUID();
		const results = await Promise.all(
			[0, 1, 2].map(() =>
				call("POST", "/api/support/tickets", {
					body: ticketBody(),
					key,
					user,
				})
			)
		);
		const statuses = results.map((r) => r.status).sort();
		expect(statuses.filter((s) => s === 201).length).toBeGreaterThanOrEqual(1);
		for (const s of statuses) {
			expect([201, 409]).toContain(s);
		}
		expect(await SupportTicketModel.countDocuments({ userId: user.id })).toBe(
			1
		);
	});

	test("a retried reply is stored once", async () => {
		const user = await makeUser();
		const created = await json(
			await call("POST", "/api/support/tickets", {
				body: ticketBody(),
				key: crypto.randomUUID(),
				user,
			})
		);
		const key = crypto.randomUUID();
		const path = `/api/support/tickets/${created.number}/replies`;
		const [a, b] = await Promise.all([
			call("POST", path, { body: { message: "More info" }, key, user }),
			call("POST", path, { body: { message: "More info" }, key, user }),
		]);
		expect([a.status, b.status]).toContain(201);
		const again = await call("POST", path, {
			body: { message: "More info" },
			key,
			user,
		});
		expect(again.status).toBe(201);
		const ticket = await SupportTicketModel.findOne({
			number: created.number,
		}).lean();
		expect(
			await SupportReplyModel.countDocuments({ ticketId: ticket?._id })
		).toBe(1);
	});
});

describe("reports", () => {
	test("a retried bug report opens one ticket; My Reports is cursor-paged", async () => {
		const user = await makeUser();
		const key = crypto.randomUUID();
		const body = { description: "Crash on spawn", evidence: "none" };
		const first = await call("POST", "/api/support/reports/bug", {
			body,
			key,
			user,
		});
		expect(first.status).toBe(201);
		const replay = await call("POST", "/api/support/reports/bug", {
			body,
			key,
			user,
		});
		expect(replay.headers.get("idempotent-replayed")).toBe("true");
		expect(await SupportReportModel.countDocuments({ userId: user.id })).toBe(
			1
		);

		for (const n of [1, 2]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential numbering
			const res = await call("POST", "/api/support/reports/bug", {
				body: { ...body, description: `Crash ${n}` },
				key: crypto.randomUUID(),
				user,
			});
			expect(res.status).toBe(201);
		}
		const page1 = await json(
			await call("GET", "/api/support/reports?limit=2", { user })
		);
		expect(page1.items).toHaveLength(2);
		expect(typeof page1.nextCursor).toBe("string");
		const page2 = await json(
			await call(
				"GET",
				`/api/support/reports?limit=2&cursor=${page1.nextCursor}`,
				{ user }
			)
		);
		expect(page2.items).toHaveLength(1);
		expect(page2.nextCursor).toBeNull();
		const ids = new Set([...page1.items, ...page2.items].map((i) => i.id));
		expect(ids.size).toBe(3);
	});

	test("content report reason accepts up to 2000 characters", async () => {
		const user = await makeUser();
		const res = await call("POST", "/api/support/reports", {
			body: {
				reason: "x".repeat(2000),
				targetId: new mongoose.Types.ObjectId().toHexString(),
				type: "post",
			},
			key: crypto.randomUUID(),
			user,
		});
		// The social models may not exist in this test process: the target is
		// then not verifiable and the report is accepted (201), or it is 404.
		expect([201, 404]).toContain(res.status);
		expect(res.status).not.toBe(400);
	});
});

describe("sponsored server orders", () => {
	test("the Idempotency-Key replaces the body field and is stored on the order", async () => {
		const user = await makeUser();
		const key = crypto.randomUUID();
		const first = await call("POST", "/api/support/startups/orders", {
			body: orderBody,
			key,
			user,
		});
		expect(first.status).toBe(201);
		const created = await json(first);
		const replay = await call("POST", "/api/support/startups/orders", {
			body: orderBody,
			key,
			user,
		});
		expect(replay.status).toBe(201);
		expect(replay.headers.get("idempotent-replayed")).toBe("true");
		expect((await json(replay)).number).toBe(created.number);
		const orders = await StartupOrderModel.find({ userId: user.id }).lean();
		expect(orders).toHaveLength(1);
		expect(orders[0]?.idempotencyKey).toBe(key);
		expect(await StartupInvoiceModel.countDocuments({ userId: user.id })).toBe(
			1
		);
	});

	test("a takeover after a lost idempotency record returns the first order (unique key guard)", async () => {
		const user = await makeUser();
		const key = crypto.randomUUID();
		const first = await json(
			await call("POST", "/api/support/startups/orders", {
				body: orderBody,
				key,
				user,
			})
		);
		await IdempotencyRecordModel.deleteMany({ key });
		const again = await call("POST", "/api/support/startups/orders", {
			body: orderBody,
			key,
			user,
		});
		expect(again.status).toBe(200);
		const body = await json(again);
		expect(body.duplicate).toBe(true);
		expect(body.number).toBe(first.number);
		expect(await StartupOrderModel.countDocuments({ userId: user.id })).toBe(1);
	});

	test("concurrent submits with one key create one order", async () => {
		const user = await makeUser();
		const key = crypto.randomUUID();
		const results = await Promise.all(
			[0, 1, 2].map(() =>
				call("POST", "/api/support/startups/orders", {
					body: orderBody,
					key,
					user,
				})
			)
		);
		for (const r of results) {
			expect([200, 201, 409]).toContain(r.status);
		}
		expect(await StartupOrderModel.countDocuments({ userId: user.id })).toBe(1);
		expect(await StartupInvoiceModel.countDocuments({ userId: user.id })).toBe(
			1
		);
	});

	test("billing is cursor-paged", async () => {
		const user = await makeUser();
		await call("POST", "/api/support/startups/orders", {
			body: orderBody,
			key: crypto.randomUUID(),
			user,
		});
		const res = await json(
			await call("GET", "/api/support/startups/invoices", { user })
		);
		expect(res.items).toHaveLength(1);
		expect(res.nextCursor).toBeNull();
	});
});

describe("admin invoices (root)", () => {
	test("issuing an invoice is exactly-once per key; orders list is page-shaped", async () => {
		const sponsor = await makeUser();
		const root = await makeUser("root");
		const order = await json(
			await call("POST", "/api/support/startups/orders", {
				body: orderBody,
				key: crypto.randomUUID(),
				user: sponsor,
			})
		);
		await StartupOrderModel.updateOne(
			{ number: order.number },
			{ $set: { status: "active" } }
		);
		const key = crypto.randomUUID();
		const body = {
			description: "Modification",
			itemId: "startup_mod",
			orderNumber: order.number,
			price: 5,
			status: "pending_payment",
		};
		const [a, b] = await Promise.all([
			call("POST", "/api/support/admin/startups/invoices", {
				body,
				key,
				user: root,
			}),
			call("POST", "/api/support/admin/startups/invoices", {
				body,
				key,
				user: root,
			}),
		]);
		expect([a.status, b.status]).toContain(201);
		const replay = await call("POST", "/api/support/admin/startups/invoices", {
			body,
			key,
			user: root,
		});
		expect(replay.status).toBe(201);
		expect(
			await StartupInvoiceModel.countDocuments({ userId: sponsor.id })
		).toBe(2);

		const list = await json(
			await call("GET", "/api/support/admin/startups/orders?limit=1", {
				user: root,
			})
		);
		expect(list.items).toHaveLength(1);
		expect(list.limit).toBe(1);
		expect(list.page).toBe(1);
		expect(list.total).toBeGreaterThanOrEqual(1);
		expect(list.pages).toBe(list.total);
	});

	test("non-root staff cannot issue invoices", async () => {
		const admin = await makeUser("admin");
		const res = await call("POST", "/api/support/admin/startups/invoices", {
			body: {},
			key: crypto.randomUUID(),
			user: admin,
		});
		expect(res.status).toBe(403);
	});
});
