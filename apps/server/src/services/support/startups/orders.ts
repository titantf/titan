// order.php: place a sponsored server order (conversation + order + first invoice).
import {
	nextSupportNumber,
	STARTUP_PLANS,
	StartupInvoiceModel,
	StartupOrderModel,
	type StartupPlan,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { casesById } from "../cases";
import { SPONSOR_ORDER_CATEGORY } from "../categories";
import { STARTUP_PLAN_INFO, STARTUP_REGIONS } from "../constants";
import { alertStaff, DISCORD_COLORS } from "../discord";
import { SupportError } from "../errors";
import { type Actor, openTicket } from "../tickets";
import { hostingPlan, termCents } from "./prices";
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
 * order.php: conversation (#1629, ../cases.ts) + startup_order (pending_payment, next payment in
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
	/** Live Alchemy price for the term; renewals keep this amount (#672). */
	const cents = termCents(await hostingPlan(), input.plan);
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
				category: SPONSOR_ORDER_CATEGORY,
				message: `**Plan**: ${input.plan}\n\n**Region**: ${input.region}\n\n**Gamemode**: ${input.gamemode}\n\n**Plugins, Assets, Maps**: \n\n${input.files}\n\n**Server Settings**: \n\n${input.settings ?? ""}`,
				ref: { id: String(number), type: "startup_order" },
				session,
				subject: `Sponsor Order (${input.gamemode} @ ${input.region} by ${actor.name})`,
			});
			const [order] = await StartupOrderModel.create(
				[
					{
						amountCents: cents,
						billedFrom: now,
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
					priceCents: cents,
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
	const [invoice, threads] = await Promise.all([
		StartupInvoiceModel.findOne({ orderId: order._id }, { number: 1 })
			.sort({ number: 1 })
			.lean(),
		casesById(order.ticketId ? [order.ticketId] : []),
	]);
	return {
		invoiceNumber: invoice?.number ?? 0,
		number: order.number,
		ticketNumber: threads.get(String(order.ticketId))?.number ?? 0,
	};
}
