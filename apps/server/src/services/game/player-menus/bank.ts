// `!bank` and `!keys` (titantf/titan#1954): what a player has, what credits,
// gems and TF2 keys are for, and a row to the game's own `!exchange` menu.
// Nothing is paid here, so there is no `act`: the website does not sell gems
// for a sign-in from the game (lib/in-game/refused-writes.ts), nor does this.
import { fullCents, fullNumber } from "@hype/contracts/number-format";

import { ENV } from "../../../env.server";
import { notFound } from "../../../lib/errors";
import { hitMongo } from "../../../lib/rate-limit";
import { SELL_GEM_CREDIT_CENTS } from "../../commerce/constants";
import { getProfileByUserId } from "../../commerce/users";
import { backpackFor } from "../../tradebot/backpack-check";
import { liveTradebotConfig } from "../../tradebot/config";
import { siteConfig } from "../../tradebot/site-config";
import type { MenuPlayer, MenuRow, MenuScreen, PlayerMenu } from "./types";

const SITE = "/bank";
const EXCHANGE_SITE = "/bank/exchange";

const tradebot = liveTradebotConfig(ENV);

/** The website's limit (routes/tradebot-order-offers.ts), on the same counter. */
const COUNT_LIMIT = {
	key: "tradebot.backpack",
	max: 30,
	windowMs: 15 * 60_000,
};

/** The game's menu: it turns new gems into credits, and leads to contracts. */
const EXCHANGE_ROW: MenuRow = {
	gap: true,
	id: "exchange",
	kind: "cmd",
	text: "Exchange: gems to credits",
};

const amountOf = (count: number, one: string) =>
	`${fullNumber(count)} ${count === 1 ? one : `${one}s`}`;

async function balancesOf({ userId }: MenuPlayer) {
	const { credits = 0, gems = 0 } = await getProfileByUserId(userId);
	return { credits, gems };
}

/* --------------------------------- pages ---------------------------------- */

/** Steam is slow and limits our calls, so only the keys page counts keys. */
async function firstPage(player: MenuPlayer): Promise<MenuScreen> {
	const { credits, gems } = await balancesOf(player);
	return {
		rows: [
			{ id: "credits", kind: "page", text: "What credits are for" },
			{ id: "gems", kind: "page", text: "What gems are for" },
			{ id: "keys", kind: "page", text: "Your TF2 keys" },
			EXCHANGE_ROW,
		],
		site: SITE,
		text: [
			`Credits: ${fullCents(credits)}`,
			`Gems: ${fullNumber(gems)}`,
			"TF2 keys: in your Steam backpack",
		],
		title: "Bank",
	};
}

async function creditsPage(player: MenuPlayer): Promise<MenuScreen> {
	const { credits } = await balancesOf(player);
	return {
		rows: [],
		site: SITE,
		text: [
			`You have ${fullCents(credits)}.`,
			"Credits are our game money. They buy items in the shop and on the market, and gift cards.",
			"You get them for levels and when you sell items or gems. They can not become gems again.",
		],
		title: "Bank -> Credits",
	};
}

async function gemsPage(player: MenuPlayer): Promise<MenuScreen> {
	const { gems } = await balancesOf(player);
	const rate = `1 gem is ${fullCents(SELL_GEM_CREDIT_CENTS)} in credits`;
	return {
		rows: [EXCHANGE_ROW],
		site: SITE,
		text: [
			`You have ${amountOf(gems, "gem")}.`,
			"Gems buy Titan+ gift passes and EXP packs. You get them while you play.",
			gems === 0
				? `${rate}.`
				: `${rate}, so yours are ${fullCents(gems * SELL_GEM_CREDIT_CENTS)}.`,
		],
		title: "Bank -> Gems",
	};
}

type SiteConfig = Awaited<ReturnType<typeof siteConfig>>;

/** What the website takes keys for now; it closes with the trade bot. */
export function keyUses({
	botOnline,
	enabled,
	exchange: { gemsPerKey, maxKeys },
	keysPerMonth,
	ordersPaused,
}: Pick<
	SiteConfig,
	"botOnline" | "enabled" | "keysPerMonth" | "ordersPaused"
> & {
	exchange: Pick<SiteConfig["exchange"], "gemsPerKey" | "maxKeys">;
}): string {
	if (!enabled) {
		return "Our trade bot takes no keys right now.";
	}
	if (ordersPaused) {
		return "Key trades are paused right now.";
	}
	if (!botOnline) {
		return "Our trade bot is offline, so key trades are paused.";
	}
	const plus = `Titan+ is ${amountOf(keysPerMonth, "key")} a month.`;
	return maxKeys > 0
		? `${plus} Or trade 1 key for ${amountOf(gemsPerKey, "gem")}.`
		: plus;
}

/** Keys are Steam items: Titan stores no number of them, so Steam is asked. */
async function keysText({ actor, userId }: MenuPlayer): Promise<string> {
	const hits = await hitMongo(
		`${COUNT_LIMIT.key}:u:${actor.id}`,
		COUNT_LIMIT.windowMs
	);
	if (hits.count > COUNT_LIMIT.max) {
		return "You looked very often. Count your keys again in 15 minutes.";
	}
	const { keys, status } = await backpackFor(userId);
	switch (status) {
		case "ok":
			return `You have ${amountOf(keys, "TF2 key")} you can trade.`;
		case "private":
			return "Your Steam inventory is private, so we can not count your keys.";
		default:
			return "Steam does not answer, so we can not count your keys now.";
	}
}

async function keysPage(player: MenuPlayer): Promise<MenuScreen> {
	const [mine, site] = await Promise.all([
		keysText(player),
		siteConfig(tradebot),
	]);
	return {
		rows: [],
		site: EXCHANGE_SITE,
		text: [
			mine,
			keyUses(site),
			"Keys stay in your Steam backpack. Start every key trade on our website, never with a player who says they are Titan.",
		],
		title: "Bank -> TF2 keys",
	};
}

export const bankMenu: PlayerMenu = {
	screen: (player, page) => {
		switch (page) {
			case "":
				return firstPage(player);
			case "credits":
				return creditsPage(player);
			case "gems":
				return gemsPage(player);
			case "keys":
				return keysPage(player);
			default:
				throw notFound();
		}
	},
};
