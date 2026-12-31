// What a line pays, in words, where the bet changes more than the coins. Pure
// (bun-tested); the "What pays" sheet shows it.
import { FORTUNE_RULES } from "@hype/contracts/fortune-catalog";
import { fortuneCoins } from "@hype/contracts/fortune-rules";
import { ffCount, ffShort } from "./fortune-number";

/** Three Ubers: one for each point of the bet, and coins for one that does not fit. */
export function uberPays(mapIndex: number, bet: number): string {
	const { shieldCap, shieldFullCoins } = FORTUNE_RULES;
	const coins = ffShort(fortuneCoins(shieldFullCoins, mapIndex, 1));
	return `${ffCount(Math.min(bet, shieldCap), "Uber")}. Each blocks one attack. You hold ${shieldCap} at most, and get ${coins} coins for each one of the bet that does not fit`;
}
