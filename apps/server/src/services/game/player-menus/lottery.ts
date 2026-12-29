// `!lottery` (titantf/titan#1954): the open lottery, the player's tickets, the
// last winners, and random tickets for lucky coins with the website's auto buy.
// Picking numbers and putting items in the pot stay on the website.
import { LOTTERY_BATCH_MAX } from "@hype/contracts/casino";
import { WINNINGS_NOTE } from "@hype/contracts/gem-withdrawals";
import { formatLeft } from "@hype/contracts/guilds-week";
import { fullCents, fullNumber } from "@hype/contracts/number-format";
import { LOTTERY_RULES, ProfileModel } from "@hype/db";
import { PLAYER_MENU_ROWS_MAX } from "@hype/game-contract";

import { badRequest, notFound, tooManyRequests } from "../../../lib/errors";
import { hitMongo } from "../../../lib/rate-limit";
import { ensureOpenLottery } from "../../casino/lottery";
import { buyRandomTickets } from "../../casino/lottery-batch";
import {
	currentLotteryView,
	lotteryHistory,
	myTickets,
} from "../../casino/lottery-reads";
import { affordableUnits } from "../../core/batch-action";
import { MENU_WIDTH } from "./screen";
import type { MenuPlayer, MenuRow, MenuScreen, PlayerMenu } from "./types";

const SITE = "/arcade/lottery";
/** Amounts to pick at once: one, then the website's "Auto buy" chips. */
const TICKET_CHIPS = [1, 10, 50, 100, 500];
const WINNERS = 10;
const SOON_MS = 60_000;

/** The website's limit (routes/casino.ts), on the same counter: one player, one limit. */
const BUY_LIMIT = { key: "casino.lottery.buy", max: 60, windowMs: 60_000 };

const BUY_ACTION = /^buy:([0-9a-f]{24}):(\d{1,4})$/;
const BUY_PAGE = /^buy:(\d{1,4})$/;
const COUNT = /^\d{1,4}$/;
const COMMAS = /,/g;

const amountOf = (count: number, one: string) =>
	`${fullNumber(count)} ${count === 1 ? one : `${one}s`}`;
const ticketsText = (count: number) => amountOf(count, "ticket");
const priceText = (count: number) =>
	amountOf(count * LOTTERY_RULES.ticketCost, "lucky coin");

const canBuy = (count: number) => count >= 1 && count <= LOTTERY_BATCH_MAX;

async function luckyCoinsOf({ userId }: MenuPlayer): Promise<number> {
	const profile = await ProfileModel.findOne(
		{ userId },
		{ luckycoins: 1 }
	).lean<{ luckycoins?: number }>();
	return profile?.luckycoins ?? 0;
}

/* --------------------------------- pages ---------------------------------- */

function drawText(drawAt: Date): string {
	const left = drawAt.getTime() - Date.now();
	return left < SOON_MS
		? "The draw is about to start"
		: `Draw in ${formatLeft(left)}`;
}

function mineText(mine: number, sold: number, chance: number): string {
	if (sold === 0) {
		return "No tickets sold yet.";
	}
	return mine === 0
		? `${ticketsText(sold)} sold, none of them yours.`
		: `You have ${fullNumber(mine)} of ${ticketsText(sold)}: ${chance.toFixed(2)}% chance.`;
}

async function firstPage(player: MenuPlayer): Promise<MenuScreen> {
	const [view, coins] = await Promise.all([
		currentLotteryView(player.actor),
		luckyCoinsOf(player),
	]);
	const { drawAt, itemCount, pot, ticketCount } = view.lottery;
	const mine = view.myTickets;
	return {
		rows: [
			{ id: "buy", kind: "page", text: "Buy tickets" },
			{
				id: "mine",
				kind: "page",
				off: mine === 0,
				text: `Your tickets (${fullNumber(mine)})`,
			},
			{ id: "won", kind: "page", text: "Last winners" },
		],
		site: SITE,
		text: [
			itemCount === 0
				? "Pot: no items yet"
				: `Pot: ${fullCents(pot)} in ${amountOf(itemCount, "item")}`,
			drawText(drawAt),
			mineText(mine, ticketCount, view.chance),
			`Lucky coins: ${fullNumber(coins)}`,
			WINNINGS_NOTE,
		],
		title: "Lottery",
	};
}

const buyRow = (lotteryId: string, count: number, most: number): MenuRow => ({
	confirm: `Buy ${ticketsText(count)} with random free numbers for ${priceText(count)}?`,
	id: `buy:${lotteryId}:${count}`,
	kind: "act",
	off: count > most,
	text: `${ticketsText(count)}, ${priceText(count)}`,
	yes: `Buy ${ticketsText(count)}`,
});

/** The amounts to pick from, or only `typed`: the one the player wrote in chat. */
async function buyPage(
	player: MenuPlayer,
	typed?: number
): Promise<MenuScreen> {
	const [lottery, coins] = await Promise.all([
		ensureOpenLottery(),
		luckyCoinsOf(player),
	]);
	const most = Math.min(
		LOTTERY_BATCH_MAX,
		affordableUnits(coins, LOTTERY_RULES.ticketCost)
	);
	const counts =
		typed === undefined
			? [...new Set([...TICKET_CHIPS, most])]
					.filter(canBuy)
					.sort((a, b) => a - b)
			: [typed];
	return {
		rows: [
			...counts.map((count) => buyRow(String(lottery._id), count, most)),
			{
				confirm: `Type how many tickets you want: 1 to ${fullNumber(LOTTERY_BATCH_MAX)}.`,
				id: "amount",
				kind: "say",
				off: most === 0,
				text: "Another amount",
			},
		],
		text: [
			coins === 0
				? "You have no lucky coins. You get them while you play."
				: `You have ${amountOf(coins, "lucky coin")}. They go back to 0 after the draw.`,
			"You get random free numbers. Every ticket has the same chance.",
		],
		title: "Lottery -> Buy tickets",
	};
}

/** "1 to 3", "10": sorted numbers with the ones in a row as one. */
function runsOf(numbers: number[]): string[] {
	const runs: { from: number; to: number }[] = [];
	for (const number of numbers) {
		const last = runs.at(-1);
		if (last && last.to === number - 1) {
			last.to = number;
		} else {
			runs.push({ from: number, to: number });
		}
	}
	return runs.map(({ from, to }) =>
		from === to ? `${from}` : `${from} to ${to}`
	);
}

/** As many `parts` in every menu row as fit. */
function packed(parts: string[]): string[] {
	const lines: string[] = [];
	for (const part of parts) {
		const longer = `${lines.at(-1)}, ${part}`;
		if (lines.length > 0 && longer.length <= MENU_WIDTH) {
			lines[lines.length - 1] = longer;
		} else {
			lines.push(part);
		}
	}
	return lines;
}

const infoRow = (text: string): MenuRow => ({ id: "", kind: "info", text });

async function minePage({ actor }: MenuPlayer): Promise<MenuScreen> {
	const lottery = await ensureOpenLottery();
	const numbers = await myTickets(String(lottery._id), actor.id);
	const title = "Lottery -> Your tickets";
	if (numbers.length === 0) {
		return {
			rows: [{ id: "buy", kind: "page", text: "Buy tickets" }],
			text: ["You have no tickets in this lottery yet."],
			title,
		};
	}
	const lines = packed(runsOf(numbers));
	const shown =
		lines.length > PLAYER_MENU_ROWS_MAX
			? [
					...lines.slice(0, PLAYER_MENU_ROWS_MAX - 1),
					"The rest is on the website",
				]
			: lines;
	return {
		rows: shown.map(infoRow),
		site: SITE,
		text: [drawText(lottery.drawAt), "Your ticket numbers:"],
		title,
	};
}

async function winnersPage({ actor }: MenuPlayer): Promise<MenuScreen> {
	// Without a role: a private winner has no name here, for moderators too.
	const { items } = await lotteryHistory({ limit: WINNERS }, { id: actor.id });
	return {
		rows: items.map(({ mine, pot, rolledOver, winner }) => {
			const won = fullCents(pot);
			if (winner) {
				return infoRow(`${won} to ${mine ? "you" : winner.name}`);
			}
			return infoRow(`${won}, ${rolledOver ? "rolled over" : "no winner"}`);
		}),
		site: `${SITE}/history`,
		text: [
			items.length === 0
				? "No lottery was drawn yet."
				: "The newest draw is first.",
		],
		title: "Lottery -> Last winners",
	};
}

/* --------------------------------- actions -------------------------------- */

const wrongAmount = () =>
	badRequest(
		`You can buy 1 to ${fullNumber(LOTTERY_BATCH_MAX)} tickets at once.`
	);

/** The amount typed in chat: nothing is bought yet, its page has the price. */
async function typedAmount(player: MenuPlayer, text: string) {
	const typed = text.replace(COMMAS, "").trim();
	const count = COUNT.test(typed) ? Number(typed) : 0;
	if (!canBuy(count)) {
		throw wrongAmount();
	}
	const coins = await luckyCoinsOf(player);
	if (affordableUnits(coins, LOTTERY_RULES.ticketCost) < count) {
		throw badRequest(
			`${ticketsText(count)}: that is ${priceText(count)}, and you have ${fullNumber(coins)}.`
		);
	}
	return {
		message: `The price is ${priceText(count)}. Pick the amount in the menu to buy.`,
		page: `buy:${count}`,
	};
}

async function buy(player: MenuPlayer, action: string) {
	const [, lotteryId, amount] = BUY_ACTION.exec(action) ?? [];
	if (!lotteryId) {
		throw notFound("That is no longer there.");
	}
	const count = Number(amount);
	if (!canBuy(count)) {
		throw wrongAmount();
	}
	const hits = await hitMongo(
		`${BUY_LIMIT.key}:u:${player.actor.id}`,
		BUY_LIMIT.windowMs
	);
	if (hits.count > BUY_LIMIT.max) {
		throw tooManyRequests("You buy tickets too fast. Try again in a minute.");
	}
	const { message, myTickets: mine } = await buyRandomTickets(player.actor, {
		count,
		lotteryId,
	});
	return { message: `${message} You now have ${ticketsText(mine)}.`, page: "" };
}

export const lotteryMenu: PlayerMenu = {
	act: (player, { action, text }) =>
		action === "amount" ? typedAmount(player, text) : buy(player, action),
	adult: true,
	screen: (player, page) => {
		switch (page) {
			case "":
				return firstPage(player);
			case "buy":
				return buyPage(player);
			case "mine":
				return minePage(player);
			case "won":
				return winnersPage(player);
			default: {
				const count = Number(BUY_PAGE.exec(page)?.[1] ?? 0);
				if (!canBuy(count)) {
					throw notFound();
				}
				return buyPage(player, count);
			}
		}
	},
};
