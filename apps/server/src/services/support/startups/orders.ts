// order.php: place a sponsored server order (ticket + order + first invoice).
import type { StartupPlan } from "@hype/db";
import {
	nextSupportNumber,
	STARTUP_PLANS,
	StartupInvoiceModel,
	StartupOrderModel,
	SupportTicketModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { STARTUP_PLAN_INFO, STARTUP_REGIONS } from "../constants";
import { alertStaff, DISCORD_COLORS } from "../discord";
import { SupportError } from "../errors";
import type { Actor } from "../tickets";
import { openTicket } from "../tickets";
import { createInvoiceDoc, DAY_MS, isDuplicateKey } from "./shared";

export interface PlaceOrderInput {
	files: string;
	gamemode: string;
	idempotencyKey?: string;
	plan: StartupPlan;
	region: string;
	settings?: string;
	slots: number;
}

/**
 * order.php: support ticket + startup_order (pending_payment, next payment in
 * 10 days) + first invoice, in one transaction. Re-submitting with the same
 * idempotency key returns the first order instead of creating another.
 */
export async function placeOrder(actor: Actor, input: PlaceOrderInput) {
	if (!STARTUP_PLANS.includes(input.plan)) {
		throw new SupportError(400, "INVALID_PLAN", "Unknown plan.");
	}
	if (!(STARTUP_REGIONS as readonly string[]).includes(input.region)) {
		throw new SupportError(400, "INVALID_REGION", "Unknown region.");
	}
	if (input.idempotencyKey) {
		const existing = await findOrderByKey(actor.userId, input.idempotencyKey);
		if (existing) {
			return { ...existing, duplicate: true };
		}
	}
	const plan = STARTUP_PLAN_INFO[input.plan];
	const now = new Date();
	let created: { number: number; invoiceNumber: number; ticketNumber: number };
	try {
		created = await withTransaction(async (session) => {
			const number = await nextSupportNumber(
				"startup_order",
				StartupOrderModel
			);
			const ticket = await openTicket({
				actor,
				category: "Sponsor Order",
				message: `**Plan**: ${input.plan}\n\n**Region**: ${input.region}\n\n**Gamemode**: ${input.gamemode}\n\n**Plugins, Assets, Maps**: \n\n${input.files}\n\n**Server Settings**: \n\n${input.settings ?? ""}`,
				ref: { id: String(number), type: "startup_order" },
				session,
				subject: `Sponsor Order (${input.gamemode} @ ${input.region} by ${actor.name})`,
			});
			const [order] = await StartupOrderModel.create(
				[
					{
						amountCents: plan.cents,
						gamemode: input.gamemode,
						idempotencyKey: input.idempotencyKey,
						nextPaymentAt: new Date(now.getTime() + 10 * DAY_MS),
						number,
						plan: input.plan,
						region: input.region,
						slots: input.slots,
						startedAt: now,
						status: "pending_payment",
						steamId: actor.steamId ?? undefined,
						ticketId: ticket._id,
						userId: actor.userId,
					},
				],
				{ session }
			);
			if (!order) {
				throw new Error("order insert failed");
			}
			const invoice = await createInvoiceDoc(
				{
					description: `Server Sponsor (${input.region})`,
					issuedAt: now,
					itemId: plan.itemId,
					orderId: order._id,
					priceCents: plan.cents,
					userId: order.userId,
				},
				session
			);
			return {
				invoiceNumber: invoice.number,
				number,
				ticketNumber: ticket.number,
			};
		});
	} catch (error) {
		if (isDuplicateKey(error) && input.idempotencyKey) {
			const existing = await findOrderByKey(actor.userId, input.idempotencyKey);
			if (existing) {
				return { ...existing, duplicate: true };
			}
		}
		throw error;
	}
	alertStaff({
		color: DISCORD_COLORS.created,
		description: input.files,
		ticketNumber: created.ticketNumber,
		title: `New Sponsored Server Order #${created.number} (${input.gamemode} @ ${input.region} by ${actor.name})`,
	});
	return { ...created, duplicate: false };
}

async function findOrderByKey(userId: string, idempotencyKey: string) {
	const order = await StartupOrderModel.findOne(
		{ idempotencyKey, userId },
		{ _id: 1, number: 1, ticketId: 1 }
	).lean();
	if (!order) {
		return null;
	}
	const [invoice, ticket] = await Promise.all([
		StartupInvoiceModel.findOne({ orderId: order._id }, { number: 1 })
			.sort({ number: 1 })
			.lean(),
		order.ticketId
			? SupportTicketModel.findById(order.ticketId, { number: 1 }).lean()
			: Promise.resolve(null),
	]);
	return {
		invoiceNumber: invoice?.number ?? 0,
		number: order.number,
		ticketNumber: ticket?.number ?? 0,
	};
}
