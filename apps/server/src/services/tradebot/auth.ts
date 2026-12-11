// Service authentication for the trade bot: bearer token (sha256 stored
// server-side, constant-time compare) + HMAC-signed request with timestamp
// (±5 min) and a single-use nonce (replay protection). Independent of the
// server ENV so it can be unit-tested with a throwaway Hono app.
import { TradeBotNonceModel } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import type { Context, MiddlewareHandler } from "hono";
import { MAX_SKEW_MS } from "./config";
import {
	canonicalRequest,
	hexEqual,
	signCanonical,
	tokenMatches,
} from "./signing";

export interface NonceStore {
	/** Record a nonce; false when it was already used (replay). */
	consume: (nonce: string, expiresAt: Date) => Promise<boolean>;
}

/** Nonces in Mongo (unique index + TTL) — shared by every server instance. */
export const mongoNonceStore: NonceStore = {
	async consume(nonce, expiresAt) {
		try {
			await TradeBotNonceModel.create({ expiresAt, nonce });
			return true;
		} catch (error) {
			if (isDuplicateKeyError(error)) {
				return false;
			}
			throw error;
		}
	},
};

export interface BotAuthSecrets {
	/** Accepted HMAC keys (more than one only during a rotation). Empty = bot API disabled. */
	hmacSecrets: string[];
	/** sha256 of the accepted bearer tokens. Empty = bot API disabled. */
	tokenSha256s: string[];
}

export interface BotAuthOptions {
	maxBodyBytes?: number;
	maxSkewMs?: number;
	nonces: NonceStore;
	now?: () => number;
	/** Audit hook for rejected requests (never receives secrets). */
	onReject?: (c: Context, code: string) => void;
	secrets: () => BotAuthSecrets;
}

const TIMESTAMP = /^\d{10,16}$/u;
const NONCE = /^[a-f0-9]{32,128}$/u;
const SIGNATURE = /^[a-f0-9]{64}$/u;

export const BOT_HEADERS = {
	nonce: "x-bot-nonce",
	signature: "x-bot-signature",
	timestamp: "x-bot-timestamp",
} as const;

interface Rejection {
	code: string;
	status: 401 | 413 | 503;
}

interface SignedParts {
	nonce: string;
	signature: string;
	timestamp: string;
}

/** Token + header shape + clock skew (cheap checks, no body read). */
function checkHeaders(
	c: Context,
	secrets: BotAuthSecrets,
	maxSkew: number,
	now: number
): Rejection | SignedParts {
	if (secrets.hmacSecrets.length === 0 || secrets.tokenSha256s.length === 0) {
		return { code: "BOT_API_DISABLED", status: 503 };
	}
	const header = c.req.header("authorization") ?? "";
	const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
	// Every hash is compared (no early exit) so timing does not reveal which one matched.
	const matches = secrets.tokenSha256s.map((h) => tokenMatches(token, h));
	if (!(token && matches.includes(true))) {
		return { code: "BOT_UNAUTHORIZED", status: 401 };
	}
	const timestamp = c.req.header(BOT_HEADERS.timestamp) ?? "";
	const nonce = (c.req.header(BOT_HEADERS.nonce) ?? "").toLowerCase();
	const signature = (c.req.header(BOT_HEADERS.signature) ?? "").toLowerCase();
	if (
		!(
			TIMESTAMP.test(timestamp) &&
			NONCE.test(nonce) &&
			SIGNATURE.test(signature)
		)
	) {
		return { code: "BOT_BAD_SIGNATURE", status: 401 };
	}
	if (Math.abs(now - Number(timestamp)) > maxSkew) {
		return { code: "BOT_STALE_REQUEST", status: 401 };
	}
	return { nonce, signature, timestamp };
}

/** HMAC over timestamp, nonce, method, path+query and body hash. */
async function checkSignature(
	c: Context,
	hmacSecrets: string[],
	parts: SignedParts,
	maxBody: number
): Promise<Rejection | null> {
	if (Number(c.req.header("content-length") ?? 0) > maxBody) {
		return { code: "BOT_BODY_TOO_LARGE", status: 413 };
	}
	const body = c.req.method === "GET" ? "" : await c.req.text();
	if (body.length > maxBody) {
		return { code: "BOT_BODY_TOO_LARGE", status: 413 };
	}
	const url = new URL(c.req.url);
	const canonical = canonicalRequest({
		body,
		method: c.req.method,
		nonce: parts.nonce,
		path: `${url.pathname}${url.search}`,
		timestamp: parts.timestamp,
	});
	const valid = hmacSecrets.map((secret) =>
		hexEqual(signCanonical(secret, canonical), parts.signature)
	);
	return valid.includes(true)
		? null
		: { code: "BOT_BAD_SIGNATURE", status: 401 };
}

export function botAuth(options: BotAuthOptions): MiddlewareHandler {
	const maxSkew = options.maxSkewMs ?? MAX_SKEW_MS;
	const maxBody = options.maxBodyBytes ?? 64 * 1024;
	const now = options.now ?? Date.now;
	return async (c, next) => {
		const reject = ({ code, status }: Rejection) => {
			options.onReject?.(c, code);
			return c.json(
				{
					error: {
						code,
						message:
							status === 503 ? "Bot API disabled" : "Bot authentication failed",
					},
				},
				status
			);
		};
		const secrets = options.secrets();
		const parts = checkHeaders(c, secrets, maxSkew, now());
		if ("code" in parts) {
			return reject(parts);
		}
		const bad = await checkSignature(c, secrets.hmacSecrets, parts, maxBody);
		if (bad) {
			return reject(bad);
		}
		// Only verified requests reach the nonce store (no store flooding).
		const fresh = await options.nonces.consume(
			parts.nonce,
			new Date(now() + maxSkew * 2)
		);
		if (!fresh) {
			return reject({ code: "BOT_REPLAYED", status: 401 });
		}
		await next();
	};
}
