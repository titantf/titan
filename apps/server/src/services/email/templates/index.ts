// Template registry (content). The pipeline (core, ../index.ts) calls
// `renderEmail(kind, data, ctx)` for every outbox row; every EmailKind has a
// template here, verify-address included. A data shape a template does not
// accept throws EmailDataError.
import type { EmailKind, RenderedEmail } from "../types";
import { appealResult, banNotice, ticketReply, verifyAddress } from "./account";
import { birthday } from "./birthday";
import {
	giftReceived,
	marketSold,
	receipt,
	tradeCompleted,
	tradeOffer,
} from "./commerce";
import type { EmailContext } from "./layout";
import { news } from "./news";
import { monthlyRecap, seasonResult } from "./recap";
import type { Template } from "./registry";

export type { EmailContext } from "./layout";
export { EmailDataError } from "./registry";

export const TEMPLATES: Readonly<Record<EmailKind, Template>> = {
	"appeal-result": appealResult,
	"ban-notice": banNotice,
	birthday,
	"gift-received": giftReceived,
	"market-sold": marketSold,
	"monthly-recap": monthlyRecap,
	news,
	receipt,
	"season-result": seasonResult,
	"ticket-reply": ticketReply,
	"trade-completed": tradeCompleted,
	"trade-offer": tradeOffer,
	"verify-address": verifyAddress,
};

/** Every kind, in a stable order (admin preview, tests). */
export const EMAIL_KINDS = Object.keys(TEMPLATES).sort() as EmailKind[];

export function renderEmail(
	kind: EmailKind,
	data: Record<string, unknown>,
	ctx: EmailContext
): RenderedEmail {
	const template = TEMPLATES[kind];
	if (!template) {
		throw new Error(`No email template for kind "${String(kind)}"`);
	}
	return template(data, ctx);
}
