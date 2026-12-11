// The three billing crons (_cron_invoice.php, _cron_cancellation.php,
// _cron_invoice_notification.php).
import { StartupInvoiceModel, StartupOrderModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import {
	INVOICE_WINDOW_MS,
	REMINDER_WINDOW_MS,
	STARTUP_PLAN_INFO,
	STARTUP_RENEWAL_ITEM_IDS,
} from "../constants";
import { notifyUser } from "../notify";
import type { InvoiceDoc, OrderDoc } from "./shared";
import {
	createInvoiceDoc,
	DAY_MS,
	invoiceHref,
	isDuplicateKey,
} from "./shared";

const DATE_FMT = new Intl.DateTimeFormat("en-US", {
	day: "2-digit",
	hour: "2-digit",
	minute: "2-digit",
	month: "short",
	timeZone: "UTC",
	year: "numeric",
});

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
	let issued = 0;
	for (const order of orders) {
		// biome-ignore lint/performance/noAwaitInLoops: one small transaction per order
		const exists = await StartupInvoiceModel.exists({
			cycleDue: order.nextPaymentAt,
			orderId: order._id,
		});
		if (exists) {
			continue;
		}
		try {
			await withTransaction(async (session) => {
				const plan = STARTUP_PLAN_INFO[order.plan];
				const invoice = await createInvoiceDoc(
					{
						cycleDue: order.nextPaymentAt,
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
			issued += 1;
		} catch (error) {
			if (!isDuplicateKey(error)) {
				throw error;
			}
		}
	}
	return { checked: orders.length, issued };
}

const RENEWAL_ITEMS = [...STARTUP_RENEWAL_ITEM_IDS];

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

/**
 * _cron_cancellation.php: unpaid invoices older than 10 days expire; the server
 * is cancelled when it was never set up, when a renewal of an active server
 * lapses, or when it was pending cancellation. (Legacy bug fixed: it updated
 * the order whose id equalled the *invoice* id.)
 */
export async function expireOverdueInvoices(now = new Date()) {
	const cutoff = new Date(now.getTime() - INVOICE_WINDOW_MS);
	const candidates = await StartupInvoiceModel.find(
		{ issuedAt: { $lte: cutoff }, status: "pending_payment" },
		{ _id: 1 }
	).lean();
	let expired = 0;
	let cancelled = 0;
	for (const { _id } of candidates) {
		// biome-ignore lint/performance/noAwaitInLoops: one small transaction per invoice
		const outcome = await withTransaction(async (session) => {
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
			if (!order || order.status === "cancelled") {
				return null;
			}
			const upd = await StartupInvoiceModel.updateOne(
				{ _id, status: "pending_payment" },
				{ $set: { status: "expired" } },
				{ session }
			);
			if (upd.modifiedCount === 0) {
				return null;
			}
			const { cancel, message } = expiryOutcome(order, invoice.itemId);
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
		if (outcome) {
			expired += 1;
			cancelled += outcome.cancel ? 1 : 0;
		}
	}
	return { cancelled, checked: candidates.length, expired };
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
	}).lean<(InvoiceDoc & { cycleDue?: Date })[]>();
	let sent = 0;
	for (const inv of invoices) {
		// biome-ignore lint/performance/noAwaitInLoops: one small transaction per invoice
		const ok = await withTransaction(async (session) => {
			const order = await StartupOrderModel.findById(inv.orderId)
				.session(session)
				.lean<OrderDoc>();
			if (
				!order ||
				order.status === "pending_cancellation" ||
				order.status === "cancelled"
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
			const due = inv.cycleDue ?? order.nextPaymentAt;
			const days = Math.max(
				0,
				Math.round((due.getTime() - now.getTime()) / DAY_MS)
			);
			const host = order.hostname || `#${order.number}`;
			await notifyUser(
				order.userId,
				{
					category: "system",
					href: invoiceHref(inv.number),
					message: `This is a reminder to make prompt payment for your sponsored's next billing cycle (${host}). Late payment will result in cancellation. The invoice will expire in ${days} days on ${DATE_FMT.format(due)} UTC.`,
					ref: inv.number,
					title: `Invoice #${inv.number} Reminder`,
					type: "support.invoice.reminder",
				},
				session
			);
			return true;
		});
		sent += ok ? 1 : 0;
	}
	return { checked: invoices.length, sent };
}
