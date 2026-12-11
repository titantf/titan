// User views: own servers (servers.php, server.php), cancellation, billing + invoices.
import type { StartupOrderStatus } from "@hype/db";
import { StartupInvoiceModel, StartupOrderModel } from "@hype/db";
import type { CursorQuery } from "@hype/db/lib/pagination";
import { cursorFilter, cursorPage } from "@hype/db/lib/pagination";

import { payOptions } from "../constants";
import { alertStaff, DISCORD_COLORS } from "../discord";
import { SupportError, supportNotFound } from "../errors";
import { loadPeople, personOrUnknown } from "../people";
import type { Actor } from "../tickets";
import type { InvoiceDoc, OrderDoc } from "./shared";
import {
	billingInfo,
	isMaster,
	liveStatusFor,
	toInvoiceRow,
	toServer,
} from "./shared";

/** servers.php: own servers except pending_payment, ORDER BY status ASC, started DESC. */
export async function listMyServers(userId: string) {
	const orders = await StartupOrderModel.find({
		status: { $ne: "pending_payment" },
		userId,
	})
		.sort({ status: 1, startedAt: -1 })
		.lean<OrderDoc[]>();
	const live = await liveStatusFor(orders.map((o) => o.ip ?? ""));
	return orders.map((o) => ({
		...toServer(o),
		billing: billingInfo(o),
		live: live.get(o.ip ?? "") ?? null,
	}));
}

/** server.php: one server, owner or master; pending orders are only visible in billing. */
export async function getServer(number: number, actor: Actor) {
	const master = isMaster(actor.role);
	const order = await StartupOrderModel.findOne({
		number,
		...(master ? {} : { userId: actor.userId }),
	}).lean<OrderDoc>();
	if (
		!order ||
		(!master &&
			(order.status === "pending_payment" || order.status === "pending_setup"))
	) {
		throw supportNotFound("Sponsored server not found.");
	}
	const invoices = await StartupInvoiceModel.find({ orderId: order._id })
		.sort({ number: -1 })
		.lean<InvoiceDoc[]>();
	const lastPaid = invoices.find((i) => i.paidAt && i.status === "paid");
	const people = master ? await loadPeople([order.userId]) : null;
	return {
		billing: billingInfo(order),
		canCancel: String(order.userId) === actor.userId,
		canEdit: master,
		invoices: invoices.map(toInvoiceRow),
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
				...toInvoiceRow(i),
				order: o
					? { gamemode: o.gamemode, number: o.number, status: o.status }
					: null,
			};
		}),
		nextCursor: page.nextCursor,
	};
}

/** invoice.php / print.php: owner or master. */
export async function getInvoice(number: number, actor: Actor) {
	const master = isMaster(actor.role);
	const invoice = await StartupInvoiceModel.findOne({
		number,
		...(master ? {} : { userId: actor.userId }),
	}).lean<InvoiceDoc>();
	if (!invoice) {
		throw supportNotFound("No Invoice");
	}
	const [order, people] = await Promise.all([
		StartupOrderModel.findById(invoice.orderId).lean<OrderDoc>(),
		loadPeople([invoice.userId]),
	]);
	let display: "unpaid" | "paid" | "expired" = "expired";
	if (invoice.status === "pending_payment") {
		display = "unpaid";
	} else if (invoice.status === "paid" || invoice.status === "pending_setup") {
		display = "paid";
	}
	return {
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
		pay: display === "unpaid" ? payOptions(invoice.priceCents) : null,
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
