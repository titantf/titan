// Account and required mail: the verification code, the sign-in link, ban notices, appeal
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
	formatDateTime,
	note,
	paragraph,
	quote,
	REASONS,
	renderLayout,
	rich,
	statTable,
} from "./layout";
import { parseData, type Template } from "./registry";

/** The player's own appeal, open to a banned account (#1474). */
const APPEAL_PATH = "/banned#appeal";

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
		sentTo: "sent to the address someone typed in on titan.tf",
		preheader: `Your titan.tf code is ${d.code}. It works for ${d.expiresInMinutes} minutes.`,
		subject: `Your titan.tf code: ${d.code}`,
		title: "Confirm your email",
	});
};

/* account-deleted (required) ----------------------------------------------- */

export const accountDeletedData = z.object({
	deletedAt: isoDate,
});

/**
 * Sent once the deletion job has run (#205). The account is gone, so the
 * mail links nowhere that needs it; the address it went to is not kept.
 */
export const accountDeleted: Template = (data, ctx) => {
	const d = parse("account-deleted", accountDeletedData, data);
	const day = `${formatDate(d.deletedAt, ctx.locale)} (UTC)`;
	return renderLayout({
		blocks: [
			rich("Your Titan account was deleted on {b}, as you asked.", day),
			paragraph(
				"Your profile, inventory, coins, trades, messages and settings are gone, and you are signed out everywhere. Posts and items other players rely on stay, with your name removed."
			),
			paragraph(
				"We keep payment and coin records, bans and the record of your welcome boost. We also keep a record that the deletion happened, for 5 years. That one holds no name or SteamID."
			),
			note(
				"This is the last email to this address. Signing in with Steam again starts a new, empty account."
			),
		],
		accountGone: true,
		ctx,
		kicker: { label: "Account", tone: "blue" },
		reason: null,
		preheader: `Your Titan account was deleted on ${day}.`,
		signOff: "support",
		subject: "Your Titan account was deleted",
		title: "Account deleted",
	});
};

/* sign-in-link (required, #208) ------------------------------------------- */

export const signInLinkData = z.object({
	expiresInMinutes: z.number().int().min(1).max(60).default(15),
	/** The page of this site to go back to (contracts/return-page.ts). */
	returnTo: z.string().startsWith("/").max(500).optional(),
	/** The one-time token; it rides in the fragment, never in a query. */
	token: z.string().regex(/^[A-Za-z0-9]{48}$/),
});

export const signInLink: Template = (data, ctx) => {
	const d = parse("sign-in-link", signInLinkData, data);
	const back = d.returnTo ? `&to=${encodeURIComponent(d.returnTo)}` : "";
	return renderLayout({
		blocks: [
			paragraph(
				"Someone asked to sign in to your Titan account with this email. If it was you, open the link in the browser you want to use."
			),
			button("Sign in to titan.tf", `/login/link#t=${d.token}${back}`),
			note(
				`The link works once, for ${d.expiresInMinutes} minutes. Didn't ask for it? Ignore this email: nobody gets in without it.`
			),
		],
		ctx,
		kicker: { label: "Sign in", tone: "blue" },
		reason: null,
		preheader: `Your one-time sign-in link. It works for ${d.expiresInMinutes} minutes.`,
		subject: "Your titan.tf sign-in link",
		title: "Sign in to Titan",
	});
};

/* ban-notice (required) ---------------------------------------------------- */

export const banNoticeData = z.object({
	expiresAt: isoDate.nullable(),
	reason: z.string().trim().min(1).max(500),
});

export const banNotice: Template = (data, ctx) => {
	const d = parse("ban-notice", banNoticeData, data);
	const until = d.expiresAt ? formatDateTime(d.expiresAt, ctx.locale) : null;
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

/** A mail opens in a browser that may hold no session. */
const APPEAL_SIGN_IN =
	"If the page asks for it, sign in with Steam first: it then shows your ban and your appeal.";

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
				"The decision and the staff replies are waiting on the appeal page."
			),
			button("Read the decision", APPEAL_PATH),
			note(APPEAL_SIGN_IN),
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
	/** A ban appeal: tickets are locked during a ban, so the link goes to /banned. */
	appeal: z.boolean().default(false),
	closed: z.boolean().default(false),
	/** The start of the staff reply (plain text, up to 300 characters). */
	excerpt: z.string().trim().max(301).default(""),
	/** The staff member's display name, signing the quote. */
	staffName: z.string().trim().max(64).default(""),
	subject: z.string().trim().max(200).default(""),
	ticketNumber: z.number().int().min(1),
});

/** What the player can do next: an appeal takes replies while it is open. */
function replyNote({ appeal, closed }: { appeal: boolean; closed: boolean }) {
	if (appeal) {
		return closed
			? APPEAL_SIGN_IN
			: `You can answer on the same page while the appeal is open and your ban lasts. ${APPEAL_SIGN_IN}`;
	}
	return closed
		? "Still stuck? Reply on the ticket and it opens again."
		: "If the ticket gets closed and you're still stuck, reply on it and it opens again.";
}

export const ticketReply: Template = (data, ctx) => {
	const d = parse("ticket-reply", ticketReplyData, data);
	const what = d.appeal ? "ban appeal" : "ticket";
	const ticket =
		d.subject && !d.appeal
			? `${what} #${d.ticketNumber} (${d.subject})`
			: `${what} #${d.ticketNumber}`;
	return renderLayout({
		blocks: [
			d.closed
				? rich("Staff answered {b} and closed it.", ticket)
				: rich("Staff answered {b}.", ticket),
			...(d.excerpt ? [quote(d.excerpt, d.staffName || "Titan support")] : []),
			button(
				"Read the reply",
				d.appeal ? APPEAL_PATH : `/tickets/${d.ticketNumber}`
			),
			note(replyNote(d)),
		],
		ctx,
		kicker: { label: d.appeal ? "Appeal" : "Support", tone: "blue" },
		reason: REASONS.account,
		preheader: `Staff answered ${ticket}.`,
		signOff: "support",
		subject: d.appeal
			? `Ban appeal #${d.ticketNumber}: new staff reply`
			: `Ticket #${d.ticketNumber}: new support reply`,
		title: d.appeal ? "Staff answered your appeal" : "Support replied",
	});
};

export type { EmailContext } from "./layout";
