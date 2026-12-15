// Money and item mail: receipts, gifts, trade offers, trades and Black Market
// sales. Round 2
// (Shared/design/titan-emails-1212.md, section 3): every one of these shows
// the thing itself (card art, item icons, the price as a big number), from the
// real event record. A value that does not exist leaves its row out.
import { z } from "zod";

import {
	bigNumber,
	button,
	emailArt,
	formatCents,
	formatDate,
	formatNumber,
	fromLine,
	type ItemRow,
	items,
	label,
	linkUrl,
	note,
	productRow,
	REASONS,
	renderLayout,
	rich,
	type StatRow,
	statTable,
} from "./layout";
import { partyLine } from "./media";
import { parseData, type Template } from "./registry";

const isoDate = z.string().refine((s) => !Number.isNaN(Date.parse(s)), {
	message: "expected an ISO date",
});
const label200 = z.string().trim().min(1).max(200);
const cents = z.number().int().min(0);
const url = z.string().trim().max(500).nullable().default(null);

/** One item: its name, its icon (site path or https PNG) and its quality. */
export const itemData = z.object({
	imageUrl: url,
	name: label200,
	quality: z.string().trim().max(40).nullable().default(null),
});

/** Older rows queued plain names; they still render, without icons. */
const itemOrName = z.union([
	label200.transform((name) => ({ imageUrl: null, name, quality: null })),
	itemData,
]);

const itemRow = (item: z.infer<typeof itemData>): ItemRow => ({
	imageUrl: item.imageUrl,
	name: item.name,
	quality: item.quality,
});

/* receipt (required) ------------------------------------------------------- */

const PRODUCT_ART = /^(titan-plus-pass|gift-card(-\d{1,4})?)$/;

export const receiptData = z.object({
	amountCents: cents,
	currency: z.string().trim().min(3).max(3),
	orderId: label200,
	paidAt: isoDate,
	/** A still in public/art/brand-cards ("titan-plus-pass", "gift-card-25"). */
	productArt: z.string().regex(PRODUCT_ART).nullable().default(null),
	productName: label200,
});

function formatMoney(amount: number, currency: string, locale: string): string {
	try {
		return new Intl.NumberFormat(locale, {
			currency: currency.toUpperCase(),
			style: "currency",
		}).format(amount / 100);
	} catch {
		return `${(amount / 100).toFixed(2)} ${currency.toUpperCase()}`;
	}
}

export const receipt: Template = (data, ctx) => {
	const d = parseData("receipt", receiptData, data);
	const amount = formatMoney(d.amountCents, d.currency, ctx.locale);
	return renderLayout({
		blocks: [
			rich(
				"Thanks for backing Titan. Your {b} is delivered and ready to go.",
				d.productName
			),
			productRow({
				amount,
				artUrl: d.productArt
					? linkUrl(`/art/brand-cards/${d.productArt}.png`)
					: null,
				name: d.productName,
			}),
			statTable([
				{ label: "Amount", value: amount },
				{ label: "Paid", value: formatDate(d.paidAt, ctx.locale) },
				{ label: "Order", value: d.orderId },
			]),
			button("View your orders", "/orders"),
			note(
				"Something off with this payment? Open a support ticket and quote the order number."
			),
		],
		ctx,
		kicker: { label: "Receipt", tone: "blue" },
		preheader: `${amount} paid for ${d.productName}. Thanks for backing Titan.`,
		reason: null,
		subject: `Your Titan receipt: ${d.productName}`,
		title: "Payment received",
	});
};

/* gift-received (account) -------------------------------------------------- */

export const giftReceivedData = z.object({
	fromAvatarUrl: url,
	fromName: z.string().trim().max(64).default(""),
	items: z.array(itemOrName).min(1).max(50),
});

export const giftReceived: Template = (data, ctx) => {
	const d = parseData("gift-received", giftReceivedData, data);
	const from = d.fromName || "A player";
	const count = d.items.length === 1 ? "1 item" : `${d.items.length} items`;
	return renderLayout({
		blocks: [
			rich(
				"You got {b}. It's waiting in your inventory.",
				d.items.length === 1 ? "a gift" : `a gift of ${count}`
			),
			fromLine(from, d.fromAvatarUrl),
			...items(d.items.map(itemRow)),
			button("Open your inventory", "/inventory"),
		],
		ctx,
		kicker: { label: "Gift", tone: "green" },
		preheader: `${count} from ${from}, waiting in your inventory.`,
		reason: REASONS.account,
		subject: `${from} sent you a gift on Titan`,
		title: "You got a gift",
	});
};

/* Trades: shared parts ------------------------------------------------------ */

const currencyData = z.object({
	amount: z.number().int().min(1),
	/** credits: cents; gems: a count. */
	currency: z.enum(["credits", "gems"]),
});
/** A traded copy: the item, plus its serial when it has one (its own page). */
const tradeItemData = itemData.extend({
	serial: z.number().int().min(1).nullable().default(null),
});
const tradeEntry = z.union([currencyData, tradeItemData]);

/** The other player and the offer's short reference, from the offer record. */
const tradeParty = {
	offerId: label200,
	partnerAvatarUrl: url,
	partnerName: z.string().trim().max(64).default(""),
	partnerSteamId: z
		.string()
		.regex(/^\d{17}$/)
		.nullable()
		.default(null),
	/** The offer's short reference ("#A1B2C3" on the site). */
	tradeRef: z.string().trim().min(1).max(32).nullable().default(null),
};

type TradeEntry = z.infer<typeof tradeEntry>;

function tradeRow(entry: TradeEntry, locale: string): ItemRow {
	if ("currency" in entry) {
		return entry.currency === "credits"
			? {
					imageUrl: emailArt("credits.png"),
					meta: formatCents(entry.amount, locale),
					name: "Credits",
				}
			: {
					imageUrl: emailArt("gems.png"),
					meta: formatNumber(entry.amount, locale),
					name: "Gems",
				};
	}
	return {
		...itemRow(entry),
		href: entry.serial ? `/item/${entry.serial}` : null,
	};
}

/** "a, b and c". */
function joinAnd(parts: readonly string[]): string {
	if (parts.length < 2) {
		return parts[0] ?? "";
	}
	return `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

/** One side in a line for the inbox preview: "Quest Alter and 2 more items, $15.00". */
export function sideSummary(
	entries: readonly TradeEntry[],
	locale: string
): string {
	const names = entries.flatMap((e) => ("currency" in e ? [] : [e.name]));
	const [first] = names;
	const rest = names.length - 1;
	const parts: string[] = [
		...(first
			? [
					rest > 0
						? `${first} and ${rest} more ${rest === 1 ? "item" : "items"}`
						: first,
				]
			: []),
		...entries.flatMap((e) => {
			if (!("currency" in e)) {
				return [];
			}
			return e.currency === "credits"
				? [`${formatCents(e.amount, locale)} in credits`]
				: [`${formatNumber(e.amount, locale)} gems`];
		}),
	];
	return parts.length > 0 ? joinAnd(parts) : "nothing";
}

/** The partner line: avatar, name linked to their profile, the offer number. */
function partner(
	d: {
		partnerAvatarUrl: string | null;
		partnerSteamId: string | null;
		tradeRef: string | null;
	},
	name: string,
	lead: string
) {
	return partyLine({
		avatarUrl: d.partnerAvatarUrl,
		href: d.partnerSteamId ? `/u/${d.partnerSteamId}` : null,
		lead,
		name,
		sub: d.tradeRef ? `Trade offer #${d.tradeRef}` : null,
	});
}

const tradeGroup = (
	title: string,
	entries: readonly TradeEntry[],
	locale: string
) =>
	entries.length > 0
		? [label(title), ...items(entries.map((e) => tradeRow(e, locale)))]
		: [];

const dateRow = (rowLabel: string, iso: string | null, locale: string) =>
	iso ? [{ label: rowLabel, value: formatDate(iso, locale) }] : [];

/* trade-offer (account) ----------------------------------------------------- */

export const tradeOfferData = z.object({
	...tradeParty,
	/** What they want from the player. */
	asked: z.array(tradeEntry).max(100).default([]),
	expiresAt: isoDate.nullable().default(null),
	/** What they put in. */
	offered: z.array(tradeEntry).max(100).default([]),
	sentAt: isoDate.nullable().default(null),
});

export const tradeOffer: Template = (data, ctx) => {
	const d = parseData("trade-offer", tradeOfferData, data);
	const name = d.partnerName || "A player";
	const offered = sideSummary(d.offered, ctx.locale);
	const asked = sideSummary(d.asked, ctx.locale);
	return renderLayout({
		blocks: [
			rich(
				d.asked.length > 0
					? "{b} wants to trade with you. Here is the whole offer, both sides."
					: "{b} sent you an offer that asks for nothing back.",
				name
			),
			partner(d, name, "From"),
			...tradeGroup("They offer", d.offered, ctx.locale),
			...tradeGroup("They want", d.asked, ctx.locale),
			statTable([
				...dateRow("Sent", d.sentAt, ctx.locale),
				...dateRow("Expires", d.expiresAt, ctx.locale),
			]),
			button("Review the offer", "/trading?view=received"),
			note(
				"Check every item on the site before you accept. Don't know this player? Leave the offer and it expires on its own."
			),
		],
		ctx,
		kicker: { label: "Trade", tone: "blue" },
		preheader:
			d.asked.length > 0
				? `They offer ${offered}. They want ${asked}.`
				: `They offer ${offered}, and want nothing back.`,
		reason: REASONS.account,
		subject: `${name} sent you a trade offer`,
		title: "New trade offer",
	});
};

/* trade-completed (account) ------------------------------------------------ */

export const tradeCompletedData = z.object({
	...tradeParty,
	acceptedAt: isoDate.nullable().default(null),
	/** What the player handed over and what they got, from the trade record. */
	gave: z.array(tradeEntry).max(100).default([]),
	got: z.array(tradeEntry).max(100).default([]),
	sentAt: isoDate.nullable().default(null),
});

export const tradeCompleted: Template = (data, ctx) => {
	const d = parseData("trade-completed", tradeCompletedData, data);
	const name = d.partnerName || "Your trade partner";
	const gotItems = d.got.some((e) => !("currency" in e));
	return renderLayout({
		blocks: [
			rich(
				"{b} accepted your offer. Everything below has changed hands.",
				name
			),
			partner(d, name, "With"),
			...tradeGroup("You got", d.got, ctx.locale),
			...tradeGroup("You gave", d.gave, ctx.locale),
			statTable([
				...dateRow("Offer sent", d.sentAt, ctx.locale),
				...dateRow("Accepted", d.acceptedAt, ctx.locale),
			]),
			gotItems
				? button("Open your inventory", "/inventory")
				: button("See your trade history", "/trading?view=history"),
			note(
				"Didn't make this offer? Leave everything as it is and open a support ticket so staff can check."
			),
		],
		ctx,
		kicker: { label: "Trade", tone: "blue" },
		preheader: `You got ${sideSummary(d.got, ctx.locale)}. You gave ${sideSummary(d.gave, ctx.locale)}.`,
		reason: REASONS.account,
		subject: `${name} accepted your trade`,
		title: "Trade complete",
	});
};

/* market-sold (account) ---------------------------------------------------- */

export const marketSoldData = z.object({
	/** Black Market fee in cents; null or 0 when none applied. */
	feeCents: cents.nullable().default(null),
	imageUrl: url,
	/** The item's name ("Rocket Launcher"; older rows: "Strange Rocket Launcher"). */
	itemLabel: label200,
	listingId: label200,
	/** Credits the seller got; defaults to price minus fee. */
	netCents: cents.nullable().default(null),
	priceCents: cents,
	quality: z.string().trim().max(40).nullable().default(null),
	soldAt: isoDate.nullable().default(null),
});

export const marketSold: Template = (data, ctx) => {
	const d = parseData("market-sold", marketSoldData, data);
	const money = (n: number) => formatCents(n, ctx.locale);
	const fee = d.feeCents && d.feeCents > 0 ? d.feeCents : null;
	const net = d.netCents ?? Math.max(0, d.priceCents - (fee ?? 0));
	// A listing taken for items only has no credit price: no price rows then.
	const paid = d.priceCents > 0;
	const rows: StatRow[] = [
		...(paid ? [{ label: "Price", value: money(d.priceCents) }] : []),
		...(paid && fee ? [{ label: "Fee", value: money(fee) }] : []),
		...(paid ? [{ label: "You got", value: `${money(net)} in credits` }] : []),
		...(d.soldAt
			? [{ label: "Sold on", value: formatDate(d.soldAt, ctx.locale) }]
			: []),
	];
	return renderLayout({
		blocks: [
			rich(
				paid
					? "Your {b} found a buyer on the Black Market. The credits are already in your account."
					: "Your {b} found a buyer on the Black Market.",
				d.itemLabel
			),
			...items([
				{ imageUrl: d.imageUrl, name: d.itemLabel, quality: d.quality },
			]),
			...(paid ? [bigNumber("Sold for", money(d.priceCents))] : []),
			statTable(rows),
			button("Open the Black Market", "/market"),
		],
		ctx,
		kicker: { label: "Black Market", tone: "green" },
		preheader: paid
			? `${money(net)} in credits is in your account.`
			: `Your ${d.itemLabel} found a buyer.`,
		reason: REASONS.account,
		subject: paid
			? `Sold: ${d.itemLabel} for ${money(d.priceCents)}`
			: `Sold: ${d.itemLabel}`,
		title: "Sold",
	});
};
