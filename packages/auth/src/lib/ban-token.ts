// Short-lived proof that a sign-in attempt was refused because the player is
// banned. The Steam callback verified the SteamID through OpenID before the
// ban check refused the session, so the token lets the /banned page show the
// player their own ban (reason, expiry, ID) and file an appeal without a
// session (legacy steamauth redirected to banned?steamid=<id>).
import { createHmac, timingSafeEqual } from "node:crypto";

/** Lifetime of a ban token (time to read the ban and write an appeal). */
export const BAN_TOKEN_TTL_SECONDS = 60 * 60;

const STEAM_ID_RE = /^\d{17}$/u;
const TOKEN_RE =
	/^(?<steamId>\d{17})\.(?<expires>\d{1,12})\.(?<mac>[A-Za-z0-9_-]{43})$/u;

const mac = (secret: string, body: string) =>
	createHmac("sha256", secret).update(`ban-token:${body}`).digest("base64url");

/** `<steamId>.<expiresUnix>.<hmac>` (URL-safe). */
export function signBanToken(
	secret: string,
	steamId: string,
	now = new Date()
): string {
	if (!STEAM_ID_RE.test(steamId)) {
		throw new Error("signBanToken: invalid SteamID64");
	}
	const exp = Math.floor(now.getTime() / 1000) + BAN_TOKEN_TTL_SECONDS;
	const body = `${steamId}.${exp}`;
	return `${body}.${mac(secret, body)}`;
}

/** The SteamID64 a valid, unexpired token was issued for, else null. */
export function verifyBanToken(
	secret: string,
	token: string | null | undefined,
	now = new Date()
): string | null {
	const m = token ? TOKEN_RE.exec(token) : null;
	if (!m) {
		return null;
	}
	const [, steamId, exp, sig] = m as unknown as [
		string,
		string,
		string,
		string,
	];
	if (Number(exp) * 1000 <= now.getTime()) {
		return null;
	}
	const expected = Buffer.from(mac(secret, `${steamId}.${exp}`));
	const given = Buffer.from(sig);
	if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
		return null;
	}
	return steamId;
}
