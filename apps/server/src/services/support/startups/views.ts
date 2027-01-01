// User views: own servers (servers.php, server.php), cancellation, billing + invoices.
import {
	StartupInvoiceModel,
	StartupOrderModel,
	type StartupOrderStatus,
} from "@hype/db";
import {
	type CursorQuery,
	cursorFilter,
	cursorPage,
} from "@hype/db/lib/pagination";

import { ownerOrRoot } from "../../../lib/owner-or-root";
import { payOptions } from "../constants";
import { alertStaff, DISCORD_COLORS } from "../discord";
import { SupportError, supportNotFound } from "../errors";
import { loadPeople, personOrUnknown } from "../people";
import type { Actor } from "../tickets";
import { keyCents } from "./prices";
import {
	billingInfo,
	type InvoiceDoc,
	invoiceDue,
	invoiceExpiresAt,
	invoiceRowState,
	isMaster,
	liveStatusFor,
	type OrderDoc,
	orderEnded,
	toInvoiceRow,
	toServer,
	toSponsorInvoiceRow,
} from "./shared";

/**
 * servers.php: own servers that were set up, the ones `getServer` opens,
 * ORDER BY status ASC, started DESC. New orders are in billing.
 */
export async function listMyServers(userId: string) {
	const orders = await StartupOrderModel.find({
		status: { $nin: ["pending_payment", "pending_setup"] },
		userId,
	})
		.sort({ status: 1, startedAt: -1 })
		.lean<OrderDoc[]>();
	const [live, key] = await Promise.all([
		liveStatusFor(orders.map((o) => o.ip ?? "")),
		keyCents(),
	]);
	return orders.map((o) => ({
		...toServer(o),
		billing: billingInfo(o, key),
		live: live.get(o.ip ?? "") ?? null,
	}));
}

/** As whom the actor opens a page of this owner; anybody else gets 404. */
function accessOf(actor: Actor, ownerId: OrderDoc["userId"], missing: string) {
	const access = ownerOrRoot({ id: actor.userId, role: actor.role }, ownerId);
	if (!access) {
		throw supportNotFound(missing);
	}
	return access;
}

const NO_SERVER = "Sponsored server not found.";

/**
 * server.php: one server, for its owner or root (#5077); a player sees pending
 * orders only in billing. Paying and cancelling stay with the owner.
 */
export async function getServer(number: number, actor: Actor) {
	const master = isMaster(actor.role);
	const order = await StartupOrderModel.findOne({ number }).lean<OrderDoc>();
	if (
		!order ||
		(!master &&
			(order.status === "pending_payment" || order.status === "pending_setup"))
	) {
		throw supportNotFound(NO_SERVER);
	}
	const access = accessOf(actor, order.userId, NO_SERVER);
	const invoices = await StartupInvoiceModel.find({ orderId: order._id })
		.sort({ number: -1 })
		.lean<InvoiceDoc[]>();
	const lastPaid = invoices.find((i) => i.paidAt && i.status === "paid");
	const [people, key] = await Promise.all([
		master ? loadPeople([order.userId]) : null,
		keyCents(),
	]);
	// Paid, and staff have not moved the date on yet: nothing to pay twice.
	const paid = invoices.some(
		(i) =>
			invoiceRowState(i) === "paid" &&
			invoiceDue(i).getTime() === order.nextPaymentAt.getTime()
	);
	const billing = paid ? null : billingInfo(order, key);
	return {
		access,
		billing: billing && access === "root" ? { ...billing, pay: null } : billing,
		canCancel: access === "owner",
		canEdit: master,
		invoices: invoices.map((i) => toSponsorInvoiceRow(i, order)),
		lastPayment:
			order.status === "active" && lastPaid ? toInvoiceRow(lastPaid) : null,
		live: order.ip
			? ((await liveStatusFor([order.ip])).get(order.ip) ?? null)
			: null,
		owner: people ? personOrUnknown(people, order.userId) : null,
		server: toServer(order),
	};
}

/** Owner requests cancellation (active → pending_cancellation); takes effect when the next invoice expires. */
export async function setCancellation(
	number: number,
	actor: Actor,
	cancel: boolean
) {
	const from: StartupOrderStatus = cancel ? "active" : "pending_cancellation";
	const to: StartupOrderStatus = cancel ? "pending_cancellation" : "active";
	const res = await StartupOrderModel.findOneAndUpdate(
		{ number, status: from, userId: actor.userId },
		{ $set: { status: to } },
		{ returnDocument: "after" }
	).lean<OrderDoc>();
	if (!res) {
		const exists = await StartupOrderModel.findOne(
			{ number, userId: actor.userId },
			{ status: 1 }
		).lean();
		if (!exists) {
			throw supportNotFound("Sponsored server not found.");
		}
		if (exists.status === to) {
			return { number, status: to };
		}
		throw new SupportError(
			409,
			"INVALID_STATE",
			cancel
				? "Only active servers can be cancelled."
				: "This server is not pending cancellation."
		);
	}
	alertStaff({
		color: cancel ? DISCORD_COLORS.closed : DISCORD_COLORS.reply,
		description: `${res.gamemode} @ ${res.region} (${res.hostname || "no host"})`,
		title: cancel
			? `Sponsored Server #${number} cancellation requested by ${actor.name}`
			: `Sponsored Server #${number} cancellation withdrawn by ${actor.name}`,
	});
	return { number, status: to };
}

/** billing.php: every invoice of the user's sponsored orders, newest first (cursor pages). */
export async function listMyInvoices(userId: string, query: CursorQuery) {
	const docs = await StartupInvoiceModel.find({
		userId,
		...cursorFilter(query.cursor, "number", -1),
	})
		.sort({ number: -1, _id: -1 })
		.limit(query.limit + 1)
		.lean<InvoiceDoc[]>();
	const page = cursorPage(docs, query.limit, (d) => ({
		id: d._id,
		v: d.number,
	}));
	const orders = await StartupOrderModel.find(
		{ _id: { $in: [...new Set(page.items.map((i) => String(i.orderId)))] } },
		{ gamemode: 1, number: 1, region: 1, status: 1 }
	).lean();
	const byId = new Map(orders.map((o) => [String(o._id), o]));
	return {
		items: page.items.map((i) => {
			const o = byId.get(String(i.orderId));
			return {
				...toSponsorInvoiceRow(i, o),
				order: o
					? { gamemode: o.gamemode, number: o.number, status: o.status }
					: null,
			};
		}),
		nextCursor: page.nextCursor,
	};
}

/** invoice.php / print.php: owner or root, who reads it and cannot pay it. */
export async function getInvoice(number: number, actor: Actor) {
	const master = isMaster(actor.role);
	const invoice = await StartupInvoiceModel.findOne({
		number,
	}).lean<InvoiceDoc>();
	if (!invoice) {
		throw supportNotFound("No Invoice");
	}
	const access = accessOf(actor, invoice.userId, "No Invoice");
	const [order, people, key] = await Promise.all([
		StartupOrderModel.findById(invoice.orderId).lean<OrderDoc>(),
		loadPeople([invoice.userId]),
		keyCents(),
	]);
	let display: "unpaid" | "paid" | "expired" = "expired";
	if (invoice.status === "pending_payment") {
		display = order && orderEnded(order) ? "expired" : "unpaid";
	} else if (invoice.status === "paid" || invoice.status === "pending_setup") {
		display = "paid";
	}
	return {
		access,
		canEdit: master,
		display,
		invoice: {
			...toInvoiceRow(invoice),
			/** Totals: amount = price (qty ignored, legacy), no fee, no tax. */
			totals: {
				feeCents: 0,
				subtotalCents: invoice.priceCents,
				taxCents: 0,
				totalCents: invoice.priceCents,
			},
		},
		order: order ? toServer(order) : null,
		owner: personOrUnknown(people, invoice.userId),
		pay:
			display === "unpaid" && access === "owner"
				? payOptions(invoice.priceCents, key)
				: null,
		/** The billing job expires an unpaid invoice from this moment (#2065). */
		payBy: display === "unpaid" ? invoiceExpiresAt(invoice) : null,
		transaction: invoice.txId
			? {
					amount: invoice.txAmount ?? "",
					date: invoice.paidAt ?? null,
					gateway: invoice.txGateway ?? "-",
					id: invoice.txId,
				}
			: null,
	};
}
