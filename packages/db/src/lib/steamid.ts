/**
 * SteamID conversions. Canonical storage format is the SteamID64 *string*
 * (e.g. "76561197960287930"). BigInt is used internally so no precision is lost.
 *
 * Accepted inputs for `toSteamId64`:
 * - Steam2:   "STEAM_0:1:123" (universe digit 0–5 ignored)
 * - Steam3:   "[U:1:246]" (also "U:1:246")
 * - SteamID64 "7656119…" (17 digits) as string / number / bigint
 * - accountId (32-bit) as number or numeric string
 */

export const STEAMID64_BASE = 76_561_197_960_265_728n;
const MAX_ACCOUNT_ID = 0xff_ff_ff_ffn;

const STEAM2_RE = /^[Ss][Tt][Ee][Aa][Mm]_[0-5]:(?<y>[01]):(?<z>\d+)$/u;
const STEAM3_RE = /^\[?U:1:(?<accountId>\d+)\]?$/iu;
const DIGITS_RE = /^\d+$/u;
const STEAMID64_RE = /^\d{17}$/u;

export class InvalidSteamId extends Error {
	constructor(input: unknown) {
		super(`Invalid SteamID: ${String(input)}`);
		this.name = "InvalidSteamId";
	}
}

function accountIdToId64(accountId: bigint, input: unknown): string {
	if (accountId < 0n || accountId > MAX_ACCOUNT_ID) {
		throw new InvalidSteamId(input);
	}
	return (STEAMID64_BASE + accountId).toString();
}

/** Convert any supported format to a SteamID64 string. Throws InvalidSteamId. */
export function toSteamId64(input: string | number | bigint): string {
	if (typeof input === "bigint") {
		return toSteamId64(input.toString());
	}
	if (typeof input === "number") {
		if (!Number.isSafeInteger(input) || input < 0) {
			throw new InvalidSteamId(input);
		}
		return toSteamId64(String(input));
	}
	const value = input.trim();
	const steam2 = STEAM2_RE.exec(value);
	if (steam2) {
		const y = BigInt(steam2[1] ?? "0");
		const z = BigInt(steam2[2] ?? "0");
		return accountIdToId64(z * 2n + y, input);
	}
	const steam3 = STEAM3_RE.exec(value);
	if (steam3) {
		return accountIdToId64(BigInt(steam3[1] ?? "0"), input);
	}
	if (DIGITS_RE.test(value)) {
		const n = BigInt(value);
		if (n <= MAX_ACCOUNT_ID) {
			return accountIdToId64(n, input);
		}
		if (n >= STEAMID64_BASE && n - STEAMID64_BASE <= MAX_ACCOUNT_ID) {
			return n.toString();
		}
	}
	throw new InvalidSteamId(input);
}

/** Like toSteamId64 but returns null instead of throwing. */
export function tryToSteamId64(
	input: string | number | bigint | null | undefined
): string | null {
	if (input === null || input === undefined) {
		return null;
	}
	try {
		return toSteamId64(input);
	} catch {
		return null;
	}
}

/** True for a canonical individual-account SteamID64 string. */
/** True for a 17-digit individual-account SteamID64 (full 32-bit account id range). */
export const isSteamId64 = (value: unknown): value is string => {
	if (typeof value !== "string" || !STEAMID64_RE.test(value)) {
		return false;
	}
	const id = BigInt(value);
	return id >= STEAMID64_BASE && id <= STEAMID64_BASE + MAX_ACCOUNT_ID;
};

/** 32-bit account id (the Steam3 number). */
export function toAccountId(input: string | number | bigint): number {
	return Number(BigInt(toSteamId64(input)) - STEAMID64_BASE);
}

/** "[U:1:246]" — legacy Titan DB stored this format in `steamid` columns. */
export const toSteam3 = (input: string | number | bigint): string =>
	`[U:1:${toAccountId(input)}]`;

/** "STEAM_0:1:123" (universe digit configurable, default 0 as used by TF2). */
export function toSteam2(
	input: string | number | bigint,
	universe = 0
): string {
	const accountId = toAccountId(input);
	return `STEAM_${universe}:${accountId % 2}:${Math.floor(accountId / 2)}`;
}

/** https://steamcommunity.com/profiles/<id64> */
export const steamProfileUrl = (input: string | number | bigint): string =>
	`https://steamcommunity.com/profiles/${toSteamId64(input)}`;
