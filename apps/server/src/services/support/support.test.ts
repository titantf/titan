// Sponsored server orders and billing jobs. Tickets are in tickets.test.ts,
// sponsorships in sponsorships.test.ts.
// bun test apps/server/src/services/support
// Runs against the local replica set (transactions) in a throwaway database.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	mongoose,
	NotificationModel,
	SponsorOrderThreadModel,
	StartupInvoiceModel,
	StartupOrderModel,
	type StartupOrderStatus,
	StockModel,
} from "@hype/db";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { SupportError } from "./errors";
import {
	adminAdvanceBillingCycle,
	adminSetNextPayment,
	expireOverdueInvoices,
	expiryOutcome,
	getInvoice,
	getServer,
	issueRenewalInvoices,
	listMyServers,
	placeOrder,
	sendInvoiceReminders,
	setCancellation,
} from "./startups";
import { rememberHostingPlan } from "./startups/prices";
import type { Actor } from "./tickets";

const DB_URL = process.env.SUPPORT_TEST_DATABASE_URL ?? SERVER_TEST_DB_URL;
const DAY = 86_400_000;

// The shared dev machine can be slow; transactions + index builds need headroom.
setDefaultTimeout(60_000);

const oid = () => new mongoose.Types.ObjectId().toHexString();
const actor = (role = "user", name = "Player"): Actor => ({
	name,
	role,
	steamId: null,
	userId: oid(),
});

/** Alchemy Small at the Europe base, so no test asks the live catalog (#672). */
const SMALL = {
	id: "spark",
	memoryMb: 4096,
	monthlyCents: 2399,
	name: "Small",
	vcpu: 2,
};

beforeAll(async () => {
	process.env.NODE_ENV = "test";
	rememberHostingPlan(SMALL);
	await mongoose.connect(DB_URL);
	await resetTestDatabase();
	await Promise.all(
		[StartupInvoiceModel, StartupOrderModel, SponsorOrderThreadModel].map((m) =>
			m.createIndexes()
		)
	);
}, 120_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("sponsored server orders", () => {
	test("places ticket + order + first invoice at the plan price", async () => {
		const me = actor();
		const res = await placeOrder(me, {
			files: "maps: vsh_2fort",
			gamemode: "Freak Fortress",
			plan: "Monthly",
			region: "Frankfurt, Germany",
			slots: 24,
		});
		const order = await StartupOrderModel.findOne({ number: res.number });
		expect(order?.status).toBe("pending_payment");
		expect(order?.amountCents).toBe(2399);
		const due = (order?.nextPaymentAt.getTime() ?? 0) - Date.now();
		expect(Math.round(due / DAY)).toBe(10);
		const invoice = await StartupInvoiceModel.findOne({ orderId: order?._id });
		expect(invoice?.itemId).toBe("startup_monthly");
		expect(invoice?.priceCents).toBe(2399);
		expect(invoice?.description).toBe("Server Sponsor (Frankfurt, Germany)");
		const ticket = await SponsorOrderThreadModel.findById(order?.ticketId);
		expect(ticket?.category).toBe("Sponsor Order");
		expect(ticket?.subject).toBe(
			"Sponsor Order (Freak Fortress @ Frankfurt, Germany by Player)"
		);
	});

	test("double submit with the same idempotency key creates exactly one order", async () => {
		const me = actor();
		const results = await Promise.allSettled(
			Array.from({ length: 8 }, () =>
				placeOrder(me, {
					files: "x",
					gamemode: "Surf",
					idempotencyKey: "order-key-123456",
					plan: "Annually",
					region: "Tokyo, Japan",
					slots: 32,
				})
			)
		);
		const ok = results.filter((r) => r.status === "fulfilled");
		expect(ok.length).toBe(8);
		const numbers = new Set(
			ok.map(
				(r) => (r as PromiseFulfilledResult<{ number: number }>).value.number
			)
		);
		expect(numbers.size).toBe(1);
		expect(await StartupOrderModel.countDocuments({ userId: me.userId })).toBe(
			1
		);
		expect(
			await StartupInvoiceModel.countDocuments({ userId: me.userId })
		).toBe(1);
		expect(
			await SponsorOrderThreadModel.countDocuments({ userId: me.userId })
		).toBe(1);
	});

	test("rejects unknown plan / region", async () => {
		await expect(
			placeOrder(actor(), {
				files: "x",
				gamemode: "x",
				plan: "Weekly" as "Monthly",
				region: "Tokyo, Japan",
				slots: 1,
			})
		).rejects.toBeInstanceOf(SupportError);
		await expect(
			placeOrder(actor(), {
				files: "x",
				gamemode: "x",
				plan: "Monthly",
				region: "Mars",
				slots: 1,
			})
		).rejects.toBeInstanceOf(SupportError);
	});

	test("invoices are private to their owner", async () => {
		await StockModel.updateOne(
			{ type: "key" },
			{ $set: { priceCents: 300, quantity: 1 } },
			{ upsert: true }
		);
		const owner = actor();
		const res = await placeOrder(owner, {
			files: "x",
			gamemode: "Jump",
			plan: "Biannually",
			region: "Singapore, Singapore",
			slots: 10,
		});
		const view = await getInvoice(res.invoiceNumber, owner);
		expect(view.display).toBe("unpaid");
		// The day the page names is the day the billing job expires it (#2065).
		expect(view.payBy?.getTime()).toBe(
			view.invoice.issuedAt.getTime() + 10 * DAY
		);
		// Six months of Small, live price × months; keys at 3.00 USD, rounded up.
		expect(view.invoice.totals.totalCents).toBe(14_394);
		expect(view.pay?.keys).toBe(48);
		expect(view.pay?.paypal).toBe("https://www.paypal.me/titantf/143.94USD");
		await expect(getInvoice(res.invoiceNumber, actor())).rejects.toMatchObject({
			status: 404,
		});
		const master = await getInvoice(res.invoiceNumber, actor("root"));
		// Root reads it at the same address; only the owner pays it (#5077).
		expect(master).toMatchObject({ access: "root", canEdit: true, pay: null });
		expect(view.access).toBe("owner");
		for (const role of ["mod", "admin"]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
			await expect(
				getInvoice(res.invoiceNumber, actor(role))
			).rejects.toMatchObject({ status: 404 });
		}
	});
});

describe("billing jobs", () => {
	beforeEach(async () => {
		await Promise.all([
			StartupOrderModel.deleteMany({}),
			StartupInvoiceModel.deleteMany({}),
			NotificationModel.deleteMany({}),
		]);
	});

	async function activeOrder(
		nextPaymentInDays: number,
		status: StartupOrderStatus = "active"
	) {
		const me = actor();
		const top = await StartupOrderModel.findOne().sort({ number: -1 }).lean();
		return StartupOrderModel.create({
			amountCents: 699,
			gamemode: "Deathrun",
			hostname: "s72.titan",
			nextPaymentAt: new Date(Date.now() + nextPaymentInDays * DAY),
			number: (top?.number ?? 1000) + 1,
			plan: "Monthly",
			region: "London, United Kingdom",
			status,
			userId: me.userId,
		});
	}

	test("renewal invoice is issued once per cycle, even when run concurrently", async () => {
		const due = await activeOrder(5);
		await activeOrder(30); // not due yet
		const runs = await Promise.all([
			issueRenewalInvoices(),
			issueRenewalInvoices(),
			issueRenewalInvoices(),
		]);
		await issueRenewalInvoices();
		expect(runs.reduce((n, r) => n + r.issued, 0)).toBe(1);
		const invoices = await StartupInvoiceModel.find({ orderId: due._id });
		expect(invoices.length).toBe(1);
		expect(invoices[0]?.itemId).toBe("startup_monthly");
		expect(invoices[0]?.cycleDue?.getTime()).toBe(due.nextPaymentAt.getTime());
		expect(
			await NotificationModel.countDocuments({ recipientId: due.userId })
		).toBe(1);
	});

	test("cancelled / pending orders are not billed", async () => {
		await activeOrder(2, "cancelled");
		await activeOrder(2, "pending_payment");
		const res = await issueRenewalInvoices();
		expect(res.issued).toBe(0);
	});

	test("overdue invoices expire and lapse the right server (idempotent)", async () => {
		const unpaidNew = await activeOrder(-1, "pending_payment");
		const lapsed = await activeOrder(-1, "active");
		const modification = await activeOrder(20, "active");
		const old = new Date(Date.now() - 11 * DAY);
		let n = 5000;
		const nextNo = () => {
			n += 1;
			return n;
		};
		const mk = (order: typeof unpaidNew, itemId: string) =>
			StartupInvoiceModel.create({
				description: "x",
				issuedAt: old,
				itemId,
				number: nextNo(),
				orderId: order._id,
				priceCents: order.amountCents,
				userId: order.userId,
			});
		await mk(unpaidNew, "startup_monthly");
		await mk(lapsed, "startup_monthly");
		await mk(modification, "region_change");
		const first = await expireOverdueInvoices();
		const second = await expireOverdueInvoices();
		expect(first).toMatchObject({ cancelled: 2, expired: 3 });
		expect(second).toMatchObject({ cancelled: 0, expired: 0 });
		expect((await StartupOrderModel.findById(unpaidNew._id))?.status).toBe(
			"cancelled"
		);
		expect((await StartupOrderModel.findById(lapsed._id))?.status).toBe(
			"cancelled"
		);
		expect((await StartupOrderModel.findById(modification._id))?.status).toBe(
			"active"
		);
		expect(
			await StartupInvoiceModel.countDocuments({ status: "expired" })
		).toBe(3);
		expect(await NotificationModel.countDocuments({})).toBe(3);
	});

	test("an unpaid invoice of a date staff moved on ends no server", async () => {
		const root = actor("root", "Owner");
		const paid = await activeOrder(9);
		const delayed = await activeOrder(9);
		const leaving = await activeOrder(9);
		const late = await activeOrder(9);
		await issueRenewalInvoices();
		await adminAdvanceBillingCycle(paid.number, root, paid.nextPaymentAt);
		await adminAdvanceBillingCycle(leaving.number, root, leaving.nextPaymentAt);
		await StartupOrderModel.updateOne(
			{ _id: leaving._id },
			{ $set: { status: "pending_cancellation" } }
		);
		await adminSetNextPayment(
			delayed.number,
			root,
			new Date(Date.now() + 14 * DAY)
		);
		const statusOf = async ({ _id }: typeof paid) =>
			(await StartupOrderModel.findById(_id))?.status;
		// Only the one whose date stands is asked to pay.
		const reminded = await sendInvoiceReminders(new Date(Date.now() + 4 * DAY));
		expect(reminded.sent).toBe(1);
		const later = new Date(Date.now() + 11 * DAY);
		expect(await expireOverdueInvoices(later)).toMatchObject({
			cancelled: 1,
			expired: 4,
		});
		expect(await statusOf(paid)).toBe("active");
		expect(await statusOf(delayed)).toBe("active");
		expect(await statusOf(leaving)).toBe("pending_cancellation");
		expect(await statusOf(late)).toBe("cancelled");
		// The delayed one lapses with the invoice of its new date.
		expect((await issueRenewalInvoices(later)).issued).toBe(1);
		await expireOverdueInvoices(new Date(Date.now() + 22 * DAY));
		expect(await statusOf(delayed)).toBe("cancelled");
	});

	test("expiry outcome mirrors the legacy cron branches", () => {
		expect(
			expiryOutcome({ plan: "Monthly", status: "pending_payment" }, "x").cancel
		).toBe(true);
		expect(
			expiryOutcome({ plan: "Monthly", status: "active" }, "startup_yearly")
				.cancel
		).toBe(true);
		expect(
			expiryOutcome({ plan: "Monthly", status: "active" }, "region_change")
				.cancel
		).toBe(false);
		expect(
			expiryOutcome({ plan: "Annually", status: "pending_cancellation" }, "x")
				.message
		).toContain("annually");
	});

	test("payment reminder is sent once inside the 7-day window", async () => {
		const order = await activeOrder(6);
		await StartupInvoiceModel.create({
			cycleDue: order.nextPaymentAt,
			description: "x",
			issuedAt: new Date(Date.now() - 4 * DAY),
			itemId: "startup_monthly",
			number: 9001,
			orderId: order._id,
			priceCents: 699,
			userId: order.userId,
		});
		const [a, b] = await Promise.all([
			sendInvoiceReminders(),
			sendInvoiceReminders(),
		]);
		expect((a?.sent ?? 0) + (b?.sent ?? 0)).toBe(1);
		expect((await sendInvoiceReminders()).sent).toBe(0);
		const note = await NotificationModel.findOne({ recipientId: order.userId });
		expect(note?.title).toBe("Invoice #9001 Reminder");
		expect(note?.message).toContain("expire in 6 days");
	});

	test("staff can advance the billing cycle exactly once per click", async () => {
		const order = await activeOrder(3);
		const root = actor("root", "Owner");
		const expected = order.nextPaymentAt;
		const results = await Promise.allSettled([
			adminAdvanceBillingCycle(order.number, root, expected),
			adminAdvanceBillingCycle(order.number, root, expected),
		]);
		expect(results.filter((r) => r.status === "fulfilled").length).toBe(1);
		const after = await StartupOrderModel.findById(order._id);
		expect((after?.nextPaymentAt.getTime() ?? 0) - expected.getTime()).toBe(
			2_629_746_000
		);
	});

	test("a new order is billed on the day of its order (#4867)", async () => {
		const { number } = await placeOrder(actor(), {
			files: "x",
			gamemode: "Surf",
			plan: "Monthly",
			region: "Tokyo, Japan",
			slots: 32,
		});
		const root = actor("root", "Owner");
		const due = async () => {
			const order = await StartupOrderModel.findOne({ number }).lean();
			if (!order?.billedFrom) {
				throw new Error("the order has no billing day");
			}
			return { from: order.billedFrom, next: order.nextPaymentAt };
		};
		const first = await due();
		await adminAdvanceBillingCycle(number, root, first.next);
		const second = await due();
		const months = (d: Date) => d.getUTCFullYear() * 12 + d.getUTCMonth();
		expect(months(second.next) - months(first.from)).toBe(1);
		await adminAdvanceBillingCycle(number, root, second.next);
		const third = await due();
		expect(months(third.next) - months(first.from)).toBe(2);
		expect(third.from).toEqual(first.from);
	});

	test("the list has only servers that also open", async () => {
		for (const status of ["pending_payment", "pending_setup"] as const) {
			// biome-ignore lint/performance/noAwaitInLoops: one order at a time
			const order = await activeOrder(5, status);
			const owner: Actor = { ...actor(), userId: String(order.userId) };
			expect(await listMyServers(owner.userId)).toEqual([]);
			await expect(getServer(order.number, owner)).rejects.toMatchObject({
				status: 404,
			});
		}
		const live = await activeOrder(5);
		const owner: Actor = { ...actor(), userId: String(live.userId) };
		const [listed] = await listMyServers(owner.userId);
		expect(listed?.number).toBe(live.number);
		expect((await getServer(live.number, owner)).server.number).toBe(
			live.number
		);
	});

	test("root opens the server of somebody else, and cannot pay or cancel it", async () => {
		const order = await activeOrder(5);
		const owner: Actor = { ...actor(), userId: String(order.userId) };
		const own = await getServer(order.number, owner);
		expect(own).toMatchObject({ access: "owner", canCancel: true });
		expect(own.billing?.pay).not.toBeNull();
		const seen = await getServer(order.number, actor("root"));
		expect(seen).toMatchObject({
			access: "root",
			billing: { dueSoon: true, pay: null },
			canCancel: false,
		});
		await expect(
			setCancellation(order.number, actor("root"), true)
		).rejects.toMatchObject({ status: 404 });
		for (const role of ["user", "mod", "admin"]) {
			// biome-ignore lint/performance/noAwaitInLoops: sequential sweep
			await expect(getServer(order.number, actor(role))).rejects.toMatchObject({
				status: 404,
			});
		}
	});

	test("owner can request and withdraw cancellation", async () => {
		const order = await activeOrder(20);
		const owner: Actor = { ...actor(), userId: String(order.userId) };
		expect((await setCancellation(order.number, owner, true)).status).toBe(
			"pending_cancellation"
		);
		await expect(
			setCancellation(order.number, actor(), true)
		).rejects.toMatchObject({
			status: 404,
		});
		expect((await setCancellation(order.number, owner, false)).status).toBe(
			"active"
		);
	});
});
