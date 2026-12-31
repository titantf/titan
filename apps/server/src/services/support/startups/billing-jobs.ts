// The three billing crons (_cron_invoice.php, _cron_cancellation.php,
// _cron_invoice_notification.php). An order or invoice that fails is passed over
// and fails the job after the others; the next hour tries it again (#6136).
import { StartupInvoiceModel, StartupOrderModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { Failures } from "../../../lib/failures";
import {
	INVOICE_WINDOW_MS,
	REMINDER_WINDOW_MS,
	STARTUP_PLAN_INFO,
	STARTUP_RENEWAL_ITEM_IDS,
} from "../constants";
import { notifyUser } from "../notify";
import {
	createInvoiceDoc,
	DAY_MS,
	type InvoiceDoc,
	invoiceDue,
	invoiceExpiresAt,
	invoiceHref,
	isDuplicateKey,
	type OrderDoc,
	orderEnded,
} from "./shared";

const DATE_FMT = new Intl.DateTimeFormat("en-US", {
	day: "2-digit",
	hour: "2-digit",
	minute: "2-digit",
	month: "short",
	timeZone: "UTC",
	year: "numeric",
});

/** Issues the renewal invoice of one order; false when its cycle has one. */
async function issueRenewal(order: OrderDoc, now: Date): Promise<boolean> {
	const due = order.nextPaymentAt;
	const exists = await StartupInvoiceModel.exists({
		$or: [
			{ cycleDue: due },
			// The first invoice of the order is for its first date (`invoiceDue`).
			{
				cycleDue: { $exists: false },
				issuedAt: new Date(due.getTime() - INVOICE_WINDOW_MS),
				status: { $nin: ["cancelled", "expired"] },
			},
		],
		orderId: order._id,
	});
	if (exists) {
		return false;
	}
	try {
		await withTransaction(async (session) => {
			const plan = STARTUP_PLAN_INFO[order.plan];
			const invoice = await createInvoiceDoc(
				{
					cycleDue: due,
					description: `Server Sponsor (${order.region})`,
					issuedAt: now,
					itemId: plan?.itemId ?? `startup_${order.plan.toLowerCase()}`,
					orderId: order._id,
					priceCents: order.amountCents,
					userId: order.userId,
				},
				session
			);
			const host = order.hostname || `#${order.number}`;
			await notifyUser(
				order.userId,
				{
					category: "system",
					href: invoiceHref(invoice.number),
					message:
						order.status === "pending_cancellation"
							? `A new invoice has been issued to you for your sponsored's next billing cycle (${host}). If you would still like to proceed with the cancellation, you can simply ignore this message.`
							: `A new invoice has been issued to you for your sponsored's next billing cycle (${host}). Please make prompt payment in time before the invoice expires.`,
					ref: invoice.number,
					title: `Invoice #${invoice.number} Issued`,
					type: "support.invoice.issued",
				},
				session
			);
		});
		return true;
	} catch (error) {
		if (isDuplicateKey(error)) {
			return false;
		}
		throw error;
	}
}

/**
 * _cron_invoice.php: issue the renewal invoice for every billable server whose
 * next payment is due within 10 days. One invoice per (order, cycle) — the
 * unique (orderId, cycleDue) index makes the job idempotent (legacy matched
 * only the day of month and could double-invoice).
 */
export async function issueRenewalInvoices(now = new Date()) {
	const orders = await StartupOrderModel.find({
		nextPaymentAt: { $lte: new Date(now.getTime() + INVOICE_WINDOW_MS) },
		status: { $in: ["active", "pending_cancellation"] },
	}).lean<OrderDoc[]>();
	const failures = new Failures();
	let issued = 0;
	for (const order of orders) {
		// biome-ignore lint/performance/noAwaitInLoops: one small transaction per order
		const done = await failures.run(
			{ action: "support.renewal_invoice_failed", order: String(order._id) },
			() => issueRenewal(order, now)
		);
		issued += done ? 1 : 0;
	}
	failures.throwIfAny("renewal invoices could not be issued");
	return { checked: orders.length, issued };
}

const RENEWAL_ITEMS = [...STARTUP_RENEWAL_ITEM_IDS];

/**
 * Staff moved the server's next payment past the date this invoice is for: the
 * cycle was marked as paid, or the sponsor got a delay. The invoice of the new
 * date decides about the server then. A new order has no later invoice, so its
 * first one always counts.
 */
function cycleMovedOn(
	order: Pick<OrderDoc, "nextPaymentAt" | "status">,
	invoice: Pick<InvoiceDoc, "cycleDue" | "issuedAt">
): boolean {
	return (
		order.status !== "pending_payment" &&
		order.nextPaymentAt > invoiceDue(invoice)
	);
}

const MOVED_ON = {
	cancel: false,
	message:
		"An invoice issued to you 10 days ago has just expired. The next payment of your sponsored is on a later date, so nothing changes for your server.",
};

/** What happens to the server when one of its invoices expires (legacy _cron_cancellation.php). */
export function expiryOutcome(
	order: Pick<OrderDoc, "plan" | "status">,
	itemId: string
): { cancel: boolean; message: string } {
	const period = order.plan.toLowerCase();
	if (order.status === "pending_payment") {
		return {
			cancel: true,
			message:
				"An invoice issued to you 10 days ago for your new sponsored order has just expired. This order is no longer valid, please place a new order if you wish to create a sponsored.",
		};
	}
	if (
		order.status === "active" &&
		RENEWAL_ITEMS.includes(itemId as (typeof RENEWAL_ITEMS)[number])
	) {
		return {
			cancel: true,
			message: `An invoice issued to you 10 days ago for your ${period} sponsored billing cycle has just expired. Your sponsored has been terminated due to late payment. If this was a mistake, please contact support immediately and pay for the next billing cycle promptly.`,
		};
	}
	if (order.status === "pending_cancellation") {
		return {
			cancel: true,
			message: `An invoice issued to you 10 days ago for your ${period} sponsored billing cycle has just expired. Your sponsored has been terminated.`,
		};
	}
	return {
		cancel: false,
		message:
			"An invoice issued to you 10 days ago for sponsored modification has just expired. This request is no longer valid.",
	};
}

/** Expires one unpaid invoice; null when there was nothing to do. */
async function expireInvoice(
	_id: InvoiceDoc["_id"],
	now: Date
): Promise<{ cancel: boolean } | null> {
	return await withTransaction(async (session) => {
		const invoice = await StartupInvoiceModel.findOne({
			_id,
			status: "pending_payment",
		})
			.session(session)
			.lean<InvoiceDoc>();
		if (!invoice) {
			return null;
		}
		const order = await StartupOrderModel.findById(invoice.orderId)
			.session(session)
			.lean<OrderDoc>();
		const upd = await StartupInvoiceModel.updateOne(
			{ _id, status: "pending_payment" },
			{ $set: { status: "expired" } },
			{ session }
		);
		if (upd.modifiedCount === 0) {
			return null;
		}
		// A server that is over has nothing left to end, and its sponsor owes
		// nothing: the invoice expires without a message.
		if (!order || orderEnded(order)) {
			return { cancel: false };
		}
		const lapse = expiryOutcome(order, invoice.itemId);
		const { cancel, message } =
			lapse.cancel && cycleMovedOn(order, invoice) ? MOVED_ON : lapse;
		if (cancel) {
			await StartupOrderModel.updateOne(
				{ _id: order._id, status: order.status },
				{ $set: { endedAt: now, status: "cancelled" } },
				{ session }
			);
		}
		await notifyUser(
			order.userId,
			{
				category: "system",
				href: invoiceHref(invoice.number),
				message,
				ref: invoice.number,
				title: `Invoice #${invoice.number} Expired`,
				type: "support.invoice.expired",
			},
			session
		);
		return { cancel };
	});
}

/**
 * _cron_cancellation.php: unpaid invoices older than 10 days expire; the server
 * is cancelled when it was never set up, when a renewal of an active server
 * lapses, or when it was pending cancellation, but not for a billing date that
 * has moved on since. (Legacy bug fixed: it updated the order whose id equalled
 * the *invoice* id.)
 */
export async function expireOverdueInvoices(now = new Date()) {
	const cutoff = new Date(now.getTime() - INVOICE_WINDOW_MS);
	const candidates = await StartupInvoiceModel.find(
		{ issuedAt: { $lte: cutoff }, status: "pending_payment" },
		{ _id: 1 }
	).lean();
	const failures = new Failures();
	let expired = 0;
	let cancelled = 0;
	for (const { _id } of candidates) {
		// biome-ignore lint/performance/noAwaitInLoops: one small transaction per invoice
		const outcome = await failures.run(
			{ action: "support.invoice_expiry_failed", invoice: String(_id) },
			() => expireInvoice(_id, now)
		);
		if (outcome) {
			expired += 1;
			cancelled += outcome.cancel ? 1 : 0;
		}
	}
	failures.throwIfAny("invoices could not be expired");
	return { cancelled, checked: candidates.length, expired };
}

/** Sends one invoice's reminder; false when it needs none. */
async function remind(inv: InvoiceDoc, now: Date): Promise<boolean> {
	return await withTransaction(async (session) => {
		const order = await StartupOrderModel.findById(inv.orderId)
			.session(session)
			.lean<OrderDoc>();
		if (
			!order ||
			order.status === "pending_cancellation" ||
			orderEnded(order) ||
			cycleMovedOn(order, inv)
		) {
			return false;
		}
		const claimed = await StartupInvoiceModel.updateOne(
			{ _id: inv._id, reminderSentAt: { $exists: false } },
			{ $set: { reminderSentAt: now } },
			{ session }
		);
		if (claimed.modifiedCount === 0) {
			return false;
		}
		const expires = invoiceExpiresAt(inv);
		const days = Math.max(
			0,
			Math.round((expires.getTime() - now.getTime()) / DAY_MS)
		);
		const host = order.hostname || `#${order.number}`;
		await notifyUser(
			order.userId,
			{
				category: "system",
				href: invoiceHref(inv.number),
				message: `This is a reminder to make prompt payment for your sponsored's next billing cycle (${host}). Late payment will result in cancellation. The invoice will expire in ${days} days on ${DATE_FMT.format(expires)} UTC.`,
				ref: inv.number,
				title: `Invoice #${inv.number} Reminder`,
				type: "support.invoice.reminder",
			},
			session
		);
		return true;
	});
}

/**
 * _cron_invoice_notification.php: one payment reminder per unpaid renewal
 * invoice once it is within 7 days of expiring (legacy re-sent it every run).
 */
export async function sendInvoiceReminders(now = new Date()) {
	const invoices = await StartupInvoiceModel.find({
		issuedAt: {
			$gt: new Date(now.getTime() - INVOICE_WINDOW_MS),
			$lte: new Date(now.getTime() - (INVOICE_WINDOW_MS - REMINDER_WINDOW_MS)),
		},
		itemId: { $in: RENEWAL_ITEMS },
		reminderSentAt: { $exists: false },
		status: "pending_payment",
	}).lean<InvoiceDoc[]>();
	const failures = new Failures();
	let sent = 0;
	for (const inv of invoices) {
		// biome-ignore lint/performance/noAwaitInLoops: one small transaction per invoice
		const ok = await failures.run(
			{ action: "support.invoice_reminder_failed", invoice: String(inv._id) },
			() => remind(inv, now)
		);
		sent += ok ? 1 : 0;
	}
	failures.throwIfAny("invoice reminders could not be sent");
	return { checked: invoices.length, sent };
}
