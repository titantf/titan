// Provably-fair helpers for coinflips and the super jackpot. Same commitment
// formats as the legacy site (so imported rounds stay verifiable), but every
// random value comes from the CSPRNG in @hype/db/lib/fair.
import { createHash } from "node:crypto";

import type { CoinflipSide } from "@hype/db";
import { randomFloat, randomHex, randomInt } from "@hype/db/lib/fair";

const ALPHANUM =
	"0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** Random [0-9a-zA-Z] string (legacy generateRandomString, now crypto RNG). */
export function randomAlphanumeric(length: number): string {
	let out = "";
	for (let i = 0; i < length; i += 1) {
		out += ALPHANUM[randomInt(0, ALPHANUM.length)];
	}
	return out;
}

/* -------------------------------- coinflip -------------------------------- */

export const coinflipHash = (
	serverSeed: string,
	win: number,
	publicSeed: string
): string => sha256(`${serverSeed}-${win}-${publicSeed}`);

/** Seeds + pre-rolled winning side for a new coinflip (committed via `hash`). */
export function newCoinflipRoll(): {
	hash: string;
	publicSeed: string;
	serverSeed: string;
	win: CoinflipSide;
} {
	const serverSeed = randomAlphanumeric(16);
	const publicSeed = randomAlphanumeric(16);
	const win = randomInt(1, 3) as CoinflipSide;
	return {
		hash: coinflipHash(serverSeed, win, publicSeed),
		publicSeed,
		serverSeed,
		win,
	};
}

/* --------------------------------- jackpot -------------------------------- */

export const jackpotHash = (
	serverSeed: string,
	publicSeed: string,
	round: number,
	winningFactor: string
): string => sha256(`${serverSeed}-${publicSeed}-${round}-${winningFactor}`);

/** Seeds for a new super jackpot round (legacy format: 32-hex server seed, 10-digit public seed). */
export function newJackpotSeeds(round: number): {
	hash: string;
	publicSeed: string;
	serverSeed: string;
	winningFactor: string;
} {
	const serverSeed = randomHex(16);
	let publicSeed = "";
	for (let i = 0; i < 5; i += 1) {
		publicSeed += String(randomInt(1, 100)).padStart(2, "0");
	}
	const winningFactor = randomFloat().toFixed(16);
	return {
		hash: jackpotHash(serverSeed, publicSeed, round, winningFactor),
		publicSeed,
		serverSeed,
		winningFactor,
	};
}

const DECIMAL = /^(?<whole>\d+)(?:\.(?<fraction>\d+))?$/u;

/** trunc(sumCents × factor) computed exactly from the decimal string (legacy bcdiv(…, 1, 2)). */
export function winningTicket(sumCents: number, winningFactor: string): number {
	const match = DECIMAL.exec(winningFactor.trim());
	if (!match) {
		throw new RangeError(`Invalid winning factor: ${winningFactor}`);
	}
	const frac = match[2] ?? "";
	const numerator = BigInt(`${match[1]}${frac}`);
	const denominator = 10n ** BigInt(frac.length);
	return Number((BigInt(sumCents) * numerator) / denominator);
}

export interface TicketHolder {
	deposit: number;
}

/**
 * Ticket ranges in deposit order: the first participant holds [0, d1], each
 * next one [prev + 1, prev + d] (1 ticket per cent). Returns the index of the
 * holder of `ticket`, or -1.
 */
export function findTicketHolder(
	participants: readonly TicketHolder[],
	ticket: number
): number {
	let previous = 0;
	for (let i = 0; i < participants.length; i += 1) {
		const deposit = participants[i]?.deposit ?? 0;
		const low = i === 0 ? previous : previous + 1;
		const high = previous + deposit;
		if (ticket >= low && ticket <= high) {
			return i;
		}
		previous += deposit;
	}
	return -1;
}

/** Ticket ranges for display. */
export function ticketRanges(
	participants: readonly TicketHolder[]
): { from: number; to: number }[] {
	let previous = 0;
	return participants.map((p, i) => {
		const range = {
			from: i === 0 ? previous : previous + 1,
			to: previous + p.deposit,
		};
		previous += p.deposit;
		return range;
	});
}

/** Legacy countdown: next half-hour boundary + 60 s. */
export function nextDrawTime(now: Date): Date {
	const seconds = Math.floor(now.getTime() / 1000);
	return new Date((seconds - (seconds % 1800) + 1860) * 1000);
}
