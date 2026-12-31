// What the cards on the arcade page show live (#2044), in one answer: every
// game's part is read on its own, so one that fails is null and the others
// stay. A game that is switched off is not read. A player under 18 gets the
// games without a stake or a draw and nothing about the others.
import type {
	ArcadeOverview,
	ArcadeOverviewGame,
} from "@hype/contracts/arcade-overview";
import type { FeatureFlagKey } from "@hype/contracts/flag-registry";
import { isSleighOpen } from "@hype/contracts/sleigh-season";

import { getFlags } from "../core/flags";
import {
	bingoStatus,
	blackjackStatus,
	coinflipsStatus,
	crashStatus,
	giveawaysStatus,
	jackpotStatus,
	lotteryStatus,
	minesStatus,
	plinkoStatus,
	pokerStatus,
	rhythmStatus,
	rouletteStatus,
	safeStatus,
	slideStatus,
} from "./overview-chance";
import {
	climbStatus,
	dailyStatus,
	farmStatus,
	fishingStatus,
	fortuneStatus,
	mineStatus,
	sleighStatus,
} from "./overview-open";
import { type OverviewViewer, part } from "./overview-part";

type Read<Game extends ArcadeOverviewGame> = (
	viewer: OverviewViewer | null
) => Promise<NonNullable<ArcadeOverview[Game]>>;

export async function arcadeOverview(
	viewer: OverviewViewer | null
): Promise<ArcadeOverview> {
	const flags = await getFlags();
	/** A game every player may see. */
	const open = <Game extends ArcadeOverviewGame>(
		game: Game,
		read: Read<Game>,
		flag?: FeatureFlagKey
	): Promise<ArcadeOverview[Game] | null> =>
		flag && !flags[flag]
			? Promise.resolve(null)
			: part(game, () => read(viewer));
	/** A game of chance, or one whose card stands with them. */
	const adult: typeof open = (game, read, flag) =>
		viewer?.minor ? Promise.resolve(null) : open(game, read, flag);
	const [
		bingo,
		blackjack,
		climb,
		coinflips,
		crash,
		daily,
		farm,
		fishing,
		fortune,
		giveaways,
		jackpot,
		lottery,
		mine,
		mines,
		plinko,
		poker,
		rhythm,
		roulette,
		safe,
		slide,
		sleigh,
	] = await Promise.all([
		adult("bingo", bingoStatus, "bingo"),
		adult("blackjack", blackjackStatus, "blackjack"),
		open("climb", climbStatus),
		adult("coinflips", coinflipsStatus),
		adult("crash", crashStatus, "crash"),
		adult("daily", dailyStatus),
		open("farm", farmStatus),
		open("fishing", fishingStatus, "fishing"),
		adult("fortune", fortuneStatus),
		adult("giveaways", giveawaysStatus),
		adult("jackpot", jackpotStatus),
		adult("lottery", lotteryStatus),
		open("mine", mineStatus, "mine"),
		adult("mines", minesStatus, "mines"),
		adult("plinko", plinkoStatus, "plinko"),
		adult("poker", pokerStatus, "poker"),
		adult("rhythm", rhythmStatus, "rhythm"),
		adult("roulette", rouletteStatus, "roulette"),
		adult("safe", safeStatus),
		adult("slide", slideStatus, "slide"),
		isSleighOpen(new Date())
			? open("sleigh", sleighStatus)
			: Promise.resolve(null),
	]);
	return {
		bingo,
		blackjack,
		climb,
		coinflips,
		crash,
		daily,
		farm,
		fishing,
		fortune,
		giveaways,
		jackpot,
		lottery,
		mine,
		mines,
		plinko,
		poker,
		rhythm,
		roulette,
		safe,
		slide,
		sleigh,
	};
}
