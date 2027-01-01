// The billing jobs of sponsored servers when one of them fails (#6136): the
// other sponsors still get their invoice, reminder and expiry, and the next run
// does the one that is left, once. Then which invoices count: those of a server
// that is over, and the first one of an order. The other rules are in
// support.test.ts.
import {
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	mongoose,
	NotificationModel,
	StartupInvoiceModel,
	StartupOrderModel,
} from "@hype/db";

import { setupTestDb } from "../../commerce/test-helpers";
import { failOnCall } from "../../market/testing/failpoint";
import {
	expireOverdueInvoices,
	issueRenewalInvoices,
	sendInvoiceReminders,
} from "./billing-jobs";
import { getInvoice, getServer, listMyInvoices } from "./views";

const DAY = 86_400_000;
const later = (days: number) => new Date(Date.now() + days * DAY);

setDefaultTimeout(60_000);
setupTestDb("billing-jobs");

beforeEach(async () => {
	await Promise.all([
		NotificationModel.deleteMany({}),
		StartupInvoiceModel.deleteMany({}),
		StartupOrderModel.deleteMany({}),
	]);
});

let number = 0;

const owner = (userId: string) => ({
	name: "Player",
	role: "user",
	steamId: null,
	userId,
});

/** An active server; with `issuedAt`, its next payment has an unpaid invoice. */
async function sponsor(nextPaymentAt: Date, issuedAt?: Date): Promise<string> {
	number += 1;
	const userId = new mongoose.Types.ObjectId();
	const order = await StartupOrderModel.create({
		amountCents: 699,
		gamemode: "Deathrun",
		nextPaymentAt,
		number,
		plan: "Monthly",
		region: "London, United Kingdom",
		status: "active",
		userId,
	});
	if (issuedAt) {
		await StartupInvoiceModel.create({
			cycleDue: nextPaymentAt,
			description: "Server Sponsor (London, United Kingdom)",
			issuedAt,
			itemId: "startup_monthly",
			number,
			orderId: order._id,
			priceCents: 699,
			userId,
		});
	}
	return String(userId);
}

/** Runs the job with the first notification failing: it says how many failed. */
async function failsOnce(job: () => Promise<unknown>, message: string) {
	const armed = failOnCall(NotificationModel, "create");
	try {
		await expect(job()).rejects.toThrow(message);
	} finally {
		armed.restore();
	}
}

const told = async (type: string) =>
	(await NotificationModel.find({ type }).lean())
		.map((row) => String(row.recipientId))
		.sort();

describe("a sponsor whose turn fails does not keep back the others", () => {
	test("renewal invoices", async () => {
		const users = [await sponsor(later(5)), await sponsor(later(5))].sort();
		await failsOnce(
			issueRenewalInvoices,
			"1 renewal invoices could not be issued"
		);
		expect(await StartupInvoiceModel.countDocuments()).toBe(1);

		expect(await issueRenewalInvoices()).toEqual({ checked: 2, issued: 1 });
		expect(await issueRenewalInvoices()).toEqual({ checked: 2, issued: 0 });
		expect(await StartupInvoiceModel.countDocuments()).toBe(2);
		expect(await told("support.invoice.issued")).toEqual(users);
	});

	test("reminders", async () => {
		const users = [
			await sponsor(later(6), later(-4)),
			await sponsor(later(6), later(-4)),
		].sort();
		await failsOnce(
			sendInvoiceReminders,
			"1 invoice reminders could not be sent"
		);
		expect(await told("support.invoice.reminder")).toHaveLength(1);

		expect(await sendInvoiceReminders()).toEqual({ checked: 1, sent: 1 });
		expect(await sendInvoiceReminders()).toEqual({ checked: 0, sent: 0 });
		expect(await told("support.invoice.reminder")).toEqual(users);
	});

	test("expired invoices", async () => {
		const users = [
			await sponsor(later(-1), later(-11)),
			await sponsor(later(-1), later(-11)),
		].sort();
		await failsOnce(expireOverdueInvoices, "1 invoices could not be expired");
		const cancelled = () =>
			StartupOrderModel.countDocuments({ status: "cancelled" });
		expect(await cancelled()).toBe(1);

		expect(await expireOverdueInvoices()).toEqual({
			cancelled: 1,
			checked: 1,
			expired: 1,
		});
		expect(await cancelled()).toBe(2);
		expect(await told("support.invoice.expired")).toEqual(users);
	});
});

describe("the open invoice of a server that is over", () => {
	test.each(["cancelled", "expired"] as const)("%s", async (status) => {
		const user = await sponsor(later(6), later(-4));
		await StartupOrderModel.updateOne({ number }, { $set: { status } });

		expect((await sendInvoiceReminders()).sent).toBe(0);
		expect(await getInvoice(number, owner(user))).toMatchObject({
			display: "expired",
			pay: null,
			payBy: null,
		});
		// Its lists say the same, and not that something is still to pay.
		const shown = [{ state: "expired", status: "expired" }];
		expect((await getServer(number, owner(user))).invoices).toMatchObject(
			shown
		);
		expect((await listMyInvoices(user, { limit: 10 })).items).toMatchObject(
			shown
		);

		const end = later(7);
		expect(await expireOverdueInvoices(end)).toEqual({
			cancelled: 0,
			checked: 1,
			expired: 1,
		});
		expect((await expireOverdueInvoices(end)).checked).toBe(0);
		expect((await StartupOrderModel.findOne({ number }))?.status).toBe(status);
		expect(await NotificationModel.countDocuments()).toBe(0);
	});
});

describe("the first invoice of an order is for its first payment date", () => {
	/** Set up by staff, who did not move the payment date on yet. */
	async function firstInvoice(status: "expired" | "paid") {
		const next = later(6);
		const user = await sponsor(next, new Date(next.getTime() - 10 * DAY));
		await StartupInvoiceModel.updateOne(
			{ number },
			{ $set: { status }, $unset: { cycleDue: 1 } }
		);
		return owner(user);
	}

	test("paid: no second invoice and nothing to pay on the server page", async () => {
		const me = await firstInvoice("paid");
		expect((await issueRenewalInvoices()).issued).toBe(0);
		expect((await getServer(number, me)).billing).toBeNull();

		// The next date is billed as always.
		await StartupOrderModel.updateOne(
			{ number },
			{ $set: { nextPaymentAt: later(8) } }
		);
		expect((await issueRenewalInvoices()).issued).toBe(1);
		expect((await getServer(number, me)).billing?.dueSoon).toBe(true);
	});

	test("expired: a server staff opened again is billed", async () => {
		await firstInvoice("expired");
		expect((await issueRenewalInvoices()).issued).toBe(1);
	});
});

test("a reminder names the day the invoice expires, not the payment date", async () => {
	const user = await sponsor(later(0), later(-4));
	expect((await sendInvoiceReminders()).sent).toBe(1);
	const note = await NotificationModel.findOne({ recipientId: user });
	expect(note?.message).toContain("expire in 6 days");
});
