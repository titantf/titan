// `!supply` (titantf/titan#1954): titan.tf/supply as a menu: what is on sale,
// one offer with its price and terms, and ordering it for yourself. Gifts, the
// order list and cancelling stay on the website.
import { randomBytes } from "node:crypto";
import { formatSpan } from "@hype/contracts/contract-time";
import { isMvmOnlyItem } from "@hype/contracts/item-modes";
import { itemTypeName } from "@hype/contracts/item-type-names";
import { fullNumber } from "@hype/contracts/number-format";
import type {
	SupplyItemLine,
	SupplyOffer,
	SupplyPage,
} from "@hype/contracts/supply";
import type { SupplyCurrency } from "@hype/contracts/supply-limits";
import { InsufficientFunds } from "@hype/db/lib/wallet";

import { HttpError, notFound, tooManyRequests } from "../../../lib/errors";
import { hitMongo } from "../../../lib/rate-limit";
import { orderDeliveryHours } from "../../commerce/supply/delivery-times";
import { supplyPage } from "../../commerce/supply/offers";
import { buySupplyOffer } from "../../commerce/supply/orders";
import { getProfileByUserId } from "../../commerce/users";
import { isPlusActive } from "../../core/badges";
import { plainCredits, plainGems } from "../../market/trade-post-text";
import { fitText, MENU_WIDTH } from "./screen";
import type { MenuPlayer, MenuRow, MenuScreen, PlayerMenu } from "./types";

const TITLE = "Supply Store";
const SITE = "/supply";
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const NONCE_BYTES = 8;

/** The website's limit (routes/commerce/common.ts), on the same counter. */
const BUY_LIMIT = { key: "commerce.purchase", max: 30, windowMs: 60_000 };

/** One offer, and what is in it. */
const PAGE_RE = /^([oi]):([0-9a-f]{24})$/;
/** Offer, the currency and price on the confirm, the id of that confirm. */
const BUY_RE = /^buy:([0-9a-f]{24}):([cg])([1-9]\d{0,8}):[0-9a-f]{16}$/;

interface Balances extends Record<SupplyCurrency, number> {
	/** The player has Titan+ now. */
	plus: boolean;
}

const moneyText = (currency: SupplyCurrency, amount: number) =>
	currency === "gems" ? plainGems(amount) : plainCredits(amount);

const priceOf = ({ currency, price }: SupplyOffer) =>
	moneyText(currency, price);

async function balancesOf({ userId }: MenuPlayer): Promise<Balances> {
	const { credits, gems, plusUntil } = await getProfileByUserId(userId);
	return {
		credits: credits ?? 0,
		gems: gems ?? 0,
		plus: isPlusActive(plusUntil),
	};
}

const spanTo = (iso: string) => formatSpan(Date.parse(iso) - Date.now());

function hoursText(hours: number): string {
	if (hours % 24 !== 0) {
		return `${fullNumber(hours)} hours`;
	}
	return hours === 24 ? "1 day" : `${hours / 24} days`;
}

const arrivalText = (offer: SupplyOffer) =>
	`Arrives in ${hoursText(orderDeliveryHours(offer.deliveryHours))}.`;

/* ---------------------------------- list ---------------------------------- */

function listRow(offer: SupplyOffer): MenuRow {
	const lead = {
		ended: "Ended",
		live: priceOf(offer),
		scheduled: "Soon",
		sold_out: "Sold out",
	}[offer.state];
	return { id: `o:${offer.id}`, kind: "page", text: `${lead}: ${offer.title}` };
}

function waitingText(waiting: SupplyPage["waiting"]): string {
	if (!waiting?.nextDeliverAt) {
		return "";
	}
	const orders = waiting.count === 1 ? "order" : "orders";
	const left = Date.parse(waiting.nextDeliverAt) - Date.now();
	const next = left > 0 ? `next in ${formatSpan(left)}` : "next one any moment";
	return `${fullNumber(waiting.count)} ${orders} on the way, ${next}.`;
}

async function firstPage(player: MenuPlayer): Promise<MenuScreen> {
	const [{ offers, rotation, waiting }, { credits, gems }] = await Promise.all([
		supplyPage(player.userId),
		balancesOf(player),
	]);
	const live = offers.filter(({ state }) => state === "live");
	const others = offers.filter(({ state }) => state !== "live");
	return {
		rows: [...live, ...others].map(listRow),
		site: SITE,
		text: [
			live.length === 0 ? "Nothing is on sale right now." : "",
			`You have ${plainCredits(credits)} and ${plainGems(gems)}.`,
			waitingText(waiting),
			rotation ? `New offers in ${spanTo(rotation.nextAt)}.` : "",
		],
		title: TITLE,
	};
}

/* -------------------------------- one offer ------------------------------- */

/** From the website's list, so an offer hidden there is hidden here. */
async function offerFor(player: MenuPlayer, id: string): Promise<SupplyOffer> {
	const { offers } = await supplyPage(player.userId);
	const offer = offers.find((o) => o.id === id);
	if (!offer) {
		throw notFound("That offer is no longer there.");
	}
	return offer;
}

function priceText(offer: SupplyOffer): string {
	const { compareAtPrice, currency, price } = offer;
	if (compareAtPrice === null || compareAtPrice <= price) {
		return `Price: ${priceOf(offer)}`;
	}
	const off = Math.max(1, Math.round((1 - price / compareAtPrice) * 100));
	return `Price: ${priceOf(offer)} instead of ${moneyText(currency, compareAtPrice)} (${off}% off)`;
}

/** Why the player can not order it now; "" when they can. */
function refusalOf(offer: SupplyOffer, balances: Balances): string {
	const { bought, currency, limitPeriod, perPlayerLimit, price } = offer;
	const balance = balances[currency];
	if (offer.state === "scheduled") {
		return `Not on sale yet. Opens in ${spanTo(offer.startsAt)}.`;
	}
	if (offer.state === "sold_out") {
		return "Sold out.";
	}
	if (offer.state === "ended") {
		return "This sale has ended.";
	}
	if (offer.plusOnly && !balances.plus) {
		return "Only Titan+ players can buy it.";
	}
	if (perPlayerLimit !== null && bought >= perPlayerLimit) {
		return limitPeriod === "day"
			? "You reached the limit for today."
			: "You reached the limit of this offer.";
	}
	return balance < price
		? `You need ${moneyText(currency, price - balance)} more.`
		: "";
}

function leftText({ endsAt, state, stock }: SupplyOffer): string {
	if (state !== "live") {
		return "";
	}
	return [
		stock
			? `${fullNumber(stock.remaining)} of ${fullNumber(stock.total)} left.`
			: "",
		endsAt ? `Ends in ${spanTo(endsAt)}.` : "",
	]
		.filter(Boolean)
		.join(" ");
}

function limitText(offer: SupplyOffer): string {
	const { bought, limitPeriod, perPlayerLimit } = offer;
	const daily = limitPeriod === "day";
	if (perPlayerLimit === null) {
		return bought > 0
			? `You ordered ${fullNumber(bought)} ${daily ? "today" : "so far"}.`
			: "";
	}
	return daily
		? `${perPlayerLimit} per player a day, you ordered ${bought}. Resets in ${formatSpan(DAY_MS - (Date.now() % DAY_MS))}.`
		: `${perPlayerLimit} per player, you have ${bought}.`;
}

const lineText = ({ name, quantity }: SupplyItemLine) =>
	`${quantity} x ${name}`;

const MVM_ONLY = ", MvM only";
const modeText = (line: SupplyItemLine) =>
	isMvmOnlyItem(line) ? MVM_ONLY : "";

/** A row holds 32 letters: the MvM note stands in place of the quality. */
const rowText = (line: SupplyItemLine) =>
	isMvmOnlyItem(line)
		? `${fitText(lineText(line), MENU_WIDTH - MVM_ONLY.length)}${MVM_ONLY}`
		: `${lineText(line)}, ${line.quality}`;

function contentText({ items }: SupplyOffer): string {
	const [first] = items;
	return first && items.length === 1
		? `${lineText(first)} (${first.quality} ${itemTypeName(first.type)}${modeText(first)})`
		: `${items.length} different items`;
}

/**
 * The id at the end is new for every page: one confirm is one order, however
 * often it is sent, and a second order on purpose starts from a new page.
 */
function buyRow(offer: SupplyOffer, balance: number, off: boolean): MenuRow {
	const { currency, id, price, title } = offer;
	const cost = priceOf(offer);
	const confirm = [
		`You pay ${cost} now.`,
		`Your balance after that: ${moneyText(currency, balance - price)}.`,
		arrivalText(offer),
		// Last: only a long title may be cut, never the money.
		`Order ${title}?`,
	].join(" ");
	return {
		confirm: off ? "" : confirm,
		id: `buy:${id}:${currency === "gems" ? "g" : "c"}${price}:${randomBytes(NONCE_BYTES).toString("hex")}`,
		kind: "act",
		off,
		text: `Order for ${cost}`,
		yes: `Pay ${cost}`,
	};
}

async function offerPage(player: MenuPlayer, id: string): Promise<MenuScreen> {
	const [offer, balances] = await Promise.all([
		offerFor(player, id),
		balancesOf(player),
	]);
	const balance = balances[offer.currency];
	const refusal = refusalOf(offer, balances);
	return {
		rows: [
			buyRow(offer, balance, refusal !== ""),
			{ id: `i:${id}`, kind: "page", text: "What is in it" },
		],
		site: SITE,
		text: [
			priceText(offer),
			[`You have ${moneyText(offer.currency, balance)}.`, refusal]
				.filter(Boolean)
				.join(" "),
			leftText(offer),
			contentText(offer),
			limitText(offer),
			`${arrivalText(offer)} Until then you can cancel it on the website.`,
		],
		title: `${TITLE} -> ${offer.title}`,
	};
}

async function contentPage(
	player: MenuPlayer,
	id: string
): Promise<MenuScreen> {
	const { items, pitch, title } = await offerFor(player, id);
	return {
		rows: items.map(
			(line): MenuRow => ({
				id: "",
				kind: "info",
				text: rowText(line),
			})
		),
		site: SITE,
		// The full name: titles and rows are cut to the width of a menu.
		text: [title, pitch],
		title: `${TITLE} -> What is in it`,
	};
}

/* --------------------------------- ordering ------------------------------- */

async function order(player: MenuPlayer, action: string) {
	const [, offerId, unit, amount] = BUY_RE.exec(action) ?? [];
	if (!offerId) {
		throw notFound("That is no longer there.");
	}
	const hits = await hitMongo(
		`${BUY_LIMIT.key}:u:${player.actor.id}`,
		BUY_LIMIT.windowMs
	);
	if (hits.count > BUY_LIMIT.max) {
		throw tooManyRequests("You order too fast. Try again in a minute.");
	}
	// Only what the player confirmed: the service refuses any other price.
	const confirmed = {
		currency: unit === "g" ? ("gems" as const) : ("credits" as const),
		price: Number(amount),
	};
	try {
		return await buySupplyOffer(
			player.userId,
			offerId,
			confirmed,
			`menu:${action}`
		);
	} catch (error) {
		// The wallet's own sentence counts credits in cents.
		if (error instanceof InsufficientFunds) {
			// biome-ignore lint/style/useErrorCause: a refusal of its own, nothing broke
			throw new HttpError(
				400,
				"INSUFFICIENT_FUNDS",
				`You do not have ${moneyText(confirmed.currency, confirmed.price)}. Nothing was charged.`
			);
		}
		throw error;
	}
}

async function buy(player: MenuPlayer, action: string) {
	const { order: placed, replayed } = await order(player, action);
	if (replayed) {
		return {
			message: `This order was placed before. Nothing more was charged: ${placed.title}`,
			page: "",
		};
	}
	const balances = await balancesOf(player);
	const hours = Math.round(
		(Date.parse(placed.deliverAt) - Date.parse(placed.orderedAt)) / HOUR_MS
	);
	return {
		message: `Ordered for ${moneyText(placed.currency, placed.price)}, you have ${moneyText(placed.currency, balances[placed.currency])} left. Arrives in ${hoursText(hours)}: ${placed.title}`,
		page: "",
	};
}

export const supplyMenu: PlayerMenu = {
	act: (player, { action }) => buy(player, action),
	screen: (player, page) => {
		if (page === "") {
			return firstPage(player);
		}
		const [, kind, id] = PAGE_RE.exec(page) ?? [];
		if (!id) {
			throw notFound();
		}
		return kind === "o" ? offerPage(player, id) : contentPage(player, id);
	},
};
