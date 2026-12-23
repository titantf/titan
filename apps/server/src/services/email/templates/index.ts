// Template registry (content). The pipeline (core, ../index.ts) calls
// `renderEmail(kind, data, ctx)` for every outbox row; every EmailKind has a
// template here, verify-address included. A data shape a template does not
// accept throws EmailDataError.
import type { EmailKind, RenderedEmail } from "../types";
import {
	accountDeleted,
	appealResult,
	banNotice,
	signInLink,
	ticketReply,
	verifyAddress,
} from "./account";
import { birthday } from "./birthday";
import {
	giftReceived,
	marketSold,
	receipt,
	tradeCompleted,
	tradeOffer,
} from "./commerce";
import { dailyDigest } from "./digest";
import type { EmailContext } from "./layout";
import { news } from "./news";
import { monthlyRecap, seasonResult } from "./recap";
import type { Template } from "./registry";
import { titanBirthday } from "./titan-birthday";
import { twoStepSetup } from "./two-step";

export type { EmailContext } from "./layout";
export { EmailDataError } from "./registry";

export const TEMPLATES: Readonly<Record<EmailKind, Template>> = {
	"account-deleted": accountDeleted,
	"appeal-result": appealResult,
	"ban-notice": banNotice,
	birthday,
	"daily-digest": dailyDigest,
	"gift-received": giftReceived,
	"market-sold": marketSold,
	"monthly-recap": monthlyRecap,
	news,
	receipt,
	"season-result": seasonResult,
	"sign-in-link": signInLink,
	"ticket-reply": ticketReply,
	"titan-birthday": titanBirthday,
	"trade-completed": tradeCompleted,
	"trade-offer": tradeOffer,
	"two-step-setup": twoStepSetup,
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
