// Account and required mail: the verification code, ban notices, appeal
// results and ticket replies (receipts, gifts, trades and sales: ./commerce).
// Each template
// validates its data (a wrong shape throws EmailDataError, the outbox marks
// the row failed) and escapes every value through the layout blocks. Copy is
// Designer 2's 12 Dec 2026 redesign (Shared/design/titan-email-spec-1212.md).
import { z } from "zod";

import {
	button,
	codeBlock,
	formatDate,
	note,
	paragraph,
	quote,
	REASONS,
	renderLayout,
	rich,
	statTable,
} from "./layout";
import { parseData, type Template } from "./registry";

const isoDate = z.string().refine((s) => !Number.isNaN(Date.parse(s)), {
	message: "expected an ISO date",
});
const parse = parseData;

/* verify-address (required) ------------------------------------------------ */

export const verifyAddressData = z.object({
	code: z.string().regex(/^\d{6}$/),
	expiresInMinutes: z.number().int().min(1).max(1440).default(15),
});

export const verifyAddress: Template = (data, ctx) => {
	const d = parse("verify-address", verifyAddressData, data);
	return renderLayout({
		blocks: [
			paragraph("Pop this code into titan.tf to confirm this inbox is yours."),
			codeBlock(d.code),
			note(
				`It works for ${d.expiresInMinutes} minutes. Didn't ask for it? Ignore this email and nothing changes.`
			),
		],
		ctx,
		kicker: { label: "Email check", tone: "blue" },
		reason: null,
		preheader: `Your titan.tf code is ${d.code}. It works for ${d.expiresInMinutes} minutes.`,
		subject: `Your titan.tf code: ${d.code}`,
		title: "Confirm your email",
	});
};

/* ban-notice (required) ---------------------------------------------------- */

export const banNoticeData = z.object({
	expiresAt: isoDate.nullable(),
	reason: z.string().trim().min(1).max(500),
});

export const banNotice: Template = (data, ctx) => {
	const d = parse("ban-notice", banNoticeData, data);
	const until = d.expiresAt
		? `${formatDate(d.expiresAt, ctx.locale)} (UTC)`
		: null;
	return renderLayout({
		blocks: [
			until
				? rich("Your Titan account is banned until {b}.", until)
				: rich("Your Titan account is banned {b}.", "permanently"),
			statTable([{ label: "Reason", value: d.reason }]),
			paragraph("Think we got it wrong? Appeal it. Staff read every appeal."),
			button("Appeal the ban", "/banned"),
		],
		ctx,
		kicker: { label: "Account", tone: "red" },
		reason: null,
		preheader: until
			? `Your Titan account is banned until ${until}.`
			: "Your Titan account is banned permanently.",
		signOff: "staff",
		subject: "Your Titan account is banned",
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
			rich(
				"Staff looked at {b} and made a decision.",
				`ban appeal #${d.ticketNumber}`
			),
			paragraph(
				"The decision and the staff reply are waiting on the appeal page."
			),
			button("Read the decision", "/banned"),
		],
		ctx,
		kicker: { label: "Appeal", tone: "blue" },
		reason: null,
		preheader: `Staff made a decision on ban appeal #${d.ticketNumber}.`,
		signOff: "staff",
		subject: `Ban appeal #${d.ticketNumber}: decision`,
		title: "Your appeal was reviewed",
	});
};

/* ticket-reply (account) --------------------------------------------------- */

export const ticketReplyData = z.object({
	/** A ban appeal: the player can not sign in, so the link goes to /banned. */
	appeal: z.boolean().default(false),
	closed: z.boolean().default(false),
	/** The start of the staff reply (plain text, up to 300 characters). */
	excerpt: z.string().trim().max(301).default(""),
	/** The staff member's display name, signing the quote. */
	staffName: z.string().trim().max(64).default(""),
	subject: z.string().trim().max(200).default(""),
	ticketNumber: z.number().int().min(1),
});

export const ticketReply: Template = (data, ctx) => {
	const d = parse("ticket-reply", ticketReplyData, data);
	const ticket = d.subject
		? `ticket #${d.ticketNumber}, ${d.subject}`
		: `ticket #${d.ticketNumber}`;
	return renderLayout({
		blocks: [
			d.closed
				? rich("Staff answered {b} and closed it.", ticket)
				: rich("Staff answered {b}.", ticket),
			...(d.excerpt ? [quote(d.excerpt, d.staffName || "Titan support")] : []),
			button(
				"Read the reply",
				d.appeal ? "/banned" : `/tickets/${d.ticketNumber}`
			),
			note(
				d.closed
					? "Still stuck? Reply on the ticket and it opens again."
					: "If the ticket gets closed and you're still stuck, reply on it and it opens again."
			),
		],
		ctx,
		kicker: { label: "Support", tone: "blue" },
		reason: REASONS.account,
		preheader: `Staff answered ${ticket}.`,
		signOff: "support",
		subject: `Ticket #${d.ticketNumber}: new support reply`,
		title: "Support replied",
	});
};

export type { EmailContext } from "./layout";
