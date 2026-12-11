// Account and required mail: the verification code, receipts, gifts, trades,
// market sales, ban notices, appeal results and ticket replies. Each template
// validates its data (a wrong shape throws EmailDataError, the outbox marks
// the row failed) and escapes every value through the layout blocks.
import { z } from "zod";

import {
	button,
	codeBlock,
	formatCents,
	formatDate,
	note,
	paragraph,
	renderLayout,
	statTable,
} from "./layout";
import type { Template } from "./registry";
import { EmailDataError } from "./registry";

const isoDate = z.string().refine((s) => !Number.isNaN(Date.parse(s)), {
	message: "expected an ISO date",
});
const label = z.string().trim().min(1).max(200);

function parse<T extends z.ZodType>(
	kind: string,
	schema: T,
	data: unknown
): z.infer<T> {
	const result = schema.safeParse(data);
	if (!result.success) {
		throw new EmailDataError(kind, result.error.issues);
	}
	return result.data;
}

/* verify-address (required) ------------------------------------------------ */

export const verifyAddressData = z.object({
	code: z.string().regex(/^\d{6}$/u),
	expiresInMinutes: z.number().int().min(1).max(1440).default(15),
});

export const verifyAddress: Template = (data, ctx) => {
	const d = parse("verify-address", verifyAddressData, data);
	return renderLayout({
		blocks: [
			paragraph("Enter this code on titan.tf to confirm your email address:"),
			codeBlock(d.code),
			note(
				`The code works for ${d.expiresInMinutes} minutes. If you did not ask for it, ignore this email: nothing changes until the code is entered.`
			),
		],
		ctx,
		optOutLabel: null,
		preheader: `Your titan.tf code is ${d.code}`,
		subject: `Your titan.tf code: ${d.code}`,
		title: "Confirm your email",
	});
};

/* receipt (required) ------------------------------------------------------- */

export const receiptData = z.object({
	amountCents: z.number().int().min(0),
	currency: z.string().trim().min(3).max(3),
	orderId: label,
	paidAt: isoDate,
	productName: label,
});

function formatMoney(cents: number, currency: string, locale: string): string {
	try {
		return new Intl.NumberFormat(locale, {
			currency: currency.toUpperCase(),
			style: "currency",
		}).format(cents / 100);
	} catch {
		return `${(cents / 100).toFixed(2)} ${currency.toUpperCase()}`;
	}
}

export const receipt: Template = (data, ctx) => {
	const d = parse("receipt", receiptData, data);
	return renderLayout({
		blocks: [
			paragraph(
				"Thanks for supporting TITAN. Your payment went through and your order is delivered."
			),
			statTable([
				{ label: "Product", value: d.productName },
				{
					label: "Amount",
					value: formatMoney(d.amountCents, d.currency, ctx.locale),
				},
				{ label: "Date", value: formatDate(d.paidAt, ctx.locale) },
				{ label: "Order", value: d.orderId },
			]),
			button("View your orders", "/orders"),
			note(
				"Questions about this payment? Open a support ticket and quote the order number."
			),
		],
		ctx,
		optOutLabel: null,
		preheader: `Receipt for ${d.productName}`,
		subject: `Your TITAN receipt: ${d.productName}`,
		title: "Payment received",
	});
};

/* gift-received (account) -------------------------------------------------- */

export const giftReceivedData = z.object({
	fromName: z.string().trim().max(64).default(""),
	items: z.array(label).min(1).max(50),
});

export const giftReceived: Template = (data, ctx) => {
	const d = parse("gift-received", giftReceivedData, data);
	const from = d.fromName || "Another player";
	const shown = d.items.slice(0, 10);
	const more = d.items.length - shown.length;
	return renderLayout({
		blocks: [
			paragraph(`${from} sent you a gift on titan.tf.`),
			statTable(shown.map((item) => ({ label: "Item", value: item }))),
			...(more > 0 ? [note(`And ${more} more.`)] : []),
			button("Open your inventory", "/inventory"),
		],
		ctx,
		optOutLabel: "account emails",
		preheader: `${from} sent you a gift`,
		subject: "You received a gift on TITAN",
		title: "You got a gift",
	});
};

/* trade-completed (account) ------------------------------------------------ */

export const tradeCompletedData = z.object({
	offerId: label,
	partnerName: z.string().trim().max(64).default(""),
});

export const tradeCompleted: Template = (data, ctx) => {
	const d = parse("trade-completed", tradeCompletedData, data);
	const partner = d.partnerName || "Your trade partner";
	return renderLayout({
		blocks: [
			paragraph(
				`${partner} accepted your trade offer. The items and currency have been swapped.`
			),
			button("View your trades", "/trading"),
			note(
				"Did not make this offer? Change nothing and open a support ticket."
			),
		],
		ctx,
		optOutLabel: "account emails",
		preheader: `${partner} accepted your trade offer`,
		subject: "Your trade offer was accepted",
		title: "Trade completed",
	});
};

/* market-sold (account) ---------------------------------------------------- */

export const marketSoldData = z.object({
	itemLabel: label,
	listingId: label,
	priceCents: z.number().int().min(0),
});

export const marketSold: Template = (data, ctx) => {
	const d = parse("market-sold", marketSoldData, data);
	const price = formatCents(d.priceCents, ctx.locale);
	return renderLayout({
		blocks: [
			paragraph(
				`Your ${d.itemLabel} sold on the Black Market. ${price} in credits is in your account.`
			),
			statTable([
				{ label: "Item", value: d.itemLabel },
				{ label: "Price", value: price },
			]),
			button("Open the Black Market", "/market"),
		],
		ctx,
		optOutLabel: "account emails",
		preheader: `Your ${d.itemLabel} sold for ${price}`,
		subject: `Sold: ${d.itemLabel}`,
		title: "Your listing sold",
	});
};

/* ban-notice (required) ---------------------------------------------------- */

export const banNoticeData = z.object({
	expiresAt: isoDate.nullable(),
	reason: z.string().trim().min(1).max(500),
});

export const banNotice: Template = (data, ctx) => {
	const d = parse("ban-notice", banNoticeData, data);
	const length = d.expiresAt
		? `until ${formatDate(d.expiresAt, ctx.locale)} (UTC)`
		: "permanently";
	return renderLayout({
		blocks: [
			paragraph(`Your TITAN account has been banned ${length}.`),
			statTable([{ label: "Reason", value: d.reason }]),
			paragraph(
				"If you think this is a mistake, you can appeal. Staff read every appeal."
			),
			button("Appeal the ban", "/banned"),
		],
		ctx,
		optOutLabel: null,
		preheader: `Your TITAN account has been banned ${length}`,
		subject: "Your TITAN account has been banned",
		title: "Account banned",
	});
};

/* appeal-result (required) ------------------------------------------------- */

export const appealResultData = z.object({
	ticketNumber: z.number().int().min(1),
});

export const appealResult: Template = (data, ctx) => {
	const d = parse("appeal-result", appealResultData, data);
	return renderLayout({
		blocks: [
			paragraph(
				`Staff reviewed your ban appeal #${d.ticketNumber} and closed it with a decision.`
			),
			paragraph(
				"Open the appeal page to read the decision and the staff reply."
			),
			button("Read the decision", "/banned"),
		],
		ctx,
		optOutLabel: null,
		preheader: `Your ban appeal #${d.ticketNumber} has a decision`,
		subject: `Ban appeal #${d.ticketNumber}: decision`,
		title: "Your appeal was reviewed",
	});
};

/* ticket-reply (account) --------------------------------------------------- */

export const ticketReplyData = z.object({
	/** A ban appeal: the player can not sign in, so the link goes to /banned. */
	appeal: z.boolean().default(false),
	closed: z.boolean().default(false),
	subject: z.string().trim().max(200).default(""),
	ticketNumber: z.number().int().min(1),
});

export const ticketReply: Template = (data, ctx) => {
	const d = parse("ticket-reply", ticketReplyData, data);
	const topic = d.subject ? ` (${d.subject})` : "";
	return renderLayout({
		blocks: [
			paragraph(
				d.closed
					? `Staff replied to your ticket #${d.ticketNumber}${topic} and closed it. Add a reply to reopen it if your issue is not solved.`
					: `Staff replied to your ticket #${d.ticketNumber}${topic}.`
			),
			button(
				"Read the reply",
				d.appeal ? "/banned" : `/tickets/${d.ticketNumber}`
			),
		],
		ctx,
		optOutLabel: "account emails",
		preheader: `New reply on ticket #${d.ticketNumber}`,
		subject: `Ticket #${d.ticketNumber}: new support reply`,
		title: "Support replied",
	});
};

export type { EmailContext } from "./layout";
