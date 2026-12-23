// Web Push without a third-party service or package (#1532): the message
// encryption of RFC 8291 (aes128gcm, RFC 8188) and the VAPID sign-in of
// RFC 8292, posted straight to the push service of the player's browser.
// Our own key pair comes from VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY; without
// them web push is off and everything else works.
import {
	createCipheriv,
	createECDH,
	hkdfSync,
	randomBytes,
	webcrypto,
} from "node:crypto";
import { isWebPushEndpoint, type WebPushMessage } from "@hype/contracts/push";
import { log } from "evlog";

import { ENV } from "../../env.server";
import { errorMessage } from "../../lib/errors";

const CURVE = "prime256v1";
const POINT_BYTES = 65;
const KEY_BYTES = 32;
const AUTH_BYTES = 16;
const RECORD_SIZE = 4096;
/** Every push service accepts at least this much plaintext in one record. */
export const WEB_PUSH_MAX_BYTES = 3000;
/** How long the push service keeps a message for a browser that is not running. */
export const WEB_PUSH_TTL_SECONDS = 12 * 3600;
const SEND_TIMEOUT_MS = 10_000;
const SEND_CONCURRENCY = 20;
/** RFC 8292: at most 24 hours. */
const TOKEN_LIFETIME_S = 12 * 3600;
const TOKEN_REUSE_MS = 6 * 3_600_000;

export interface VapidKeys {
	privateKey: string;
	publicKey: string;
	/** Contact for the push services: `mailto:` or an https URL. */
	subject: string;
}

const bytes = (value: string) => Buffer.from(value, "base64url");

/** The configured key pair, or null (missing or malformed: web push is off). */
export function vapidKeys(
	env: {
		VAPID_PRIVATE_KEY?: string;
		VAPID_PUBLIC_KEY?: string;
		VAPID_SUBJECT?: string;
	} = ENV
): VapidKeys | null {
	const publicKey = env.VAPID_PUBLIC_KEY?.trim() ?? "";
	const privateKey = env.VAPID_PRIVATE_KEY?.trim() ?? "";
	if (
		bytes(publicKey).length !== POINT_BYTES ||
		bytes(privateKey).length !== KEY_BYTES
	) {
		return null;
	}
	return {
		privateKey,
		publicKey,
		subject: env.VAPID_SUBJECT?.trim() || new URL(ENV.BETTER_AUTH_URL).origin,
	};
}

const derive = (
	secret: Uint8Array,
	salt: Uint8Array,
	info: Uint8Array,
	length: number
) => Buffer.from(hkdfSync("sha256", secret, salt, info, length));

/**
 * One aes128gcm record for the browser with these keys (RFC 8291, 3.4).
 * `fixed` pins the sender key and salt to the RFC's example in tests.
 */
export function encryptWebPush(
	plaintext: Uint8Array,
	keys: { auth: string; p256dh: string },
	fixed?: { privateKey: Uint8Array; salt: Uint8Array }
): Buffer {
	const browserKey = bytes(keys.p256dh);
	const auth = bytes(keys.auth);
	if (browserKey.length !== POINT_BYTES || auth.length !== AUTH_BYTES) {
		throw new Error("Malformed web push keys");
	}
	const sender = createECDH(CURVE);
	if (fixed) {
		sender.setPrivateKey(fixed.privateKey);
	} else {
		sender.generateKeys();
	}
	const senderKey = sender.getPublicKey();
	const salt = fixed?.salt ?? randomBytes(16);
	const secret = derive(
		sender.computeSecret(browserKey),
		auth,
		Buffer.concat([Buffer.from("WebPush: info\0"), browserKey, senderKey]),
		32
	);
	const contentKey = derive(
		secret,
		salt,
		Buffer.from("Content-Encoding: aes128gcm\0"),
		16
	);
	const nonce = derive(
		secret,
		salt,
		Buffer.from("Content-Encoding: nonce\0"),
		12
	);
	const cipher = createCipheriv("aes-128-gcm", contentKey, nonce);
	const header = Buffer.alloc(21);
	header.set(salt, 0);
	header.writeUInt32BE(RECORD_SIZE, 16);
	header.writeUInt8(POINT_BYTES, 20);
	return Buffer.concat([
		header,
		senderKey,
		cipher.update(plaintext),
		// 0x02 ends the last (only) record.
		cipher.update(Buffer.from([2])),
		cipher.final(),
		cipher.getAuthTag(),
	]);
}

const json64 = (value: unknown) =>
	Buffer.from(JSON.stringify(value)).toString("base64url");

/** `Authorization` header for one push service (RFC 8292). */
export async function vapidAuthorization(
	audience: string,
	keys: VapidKeys,
	now = new Date()
): Promise<string> {
	const point = bytes(keys.publicKey);
	const key = await webcrypto.subtle.importKey(
		"jwk",
		{
			crv: "P-256",
			d: keys.privateKey.replaceAll("=", ""),
			kty: "EC",
			x: point.subarray(1, 33).toString("base64url"),
			y: point.subarray(33).toString("base64url"),
		},
		{ name: "ECDSA", namedCurve: "P-256" },
		false,
		["sign"]
	);
	const unsigned = `${json64({ alg: "ES256", typ: "JWT" })}.${json64({
		aud: audience,
		exp: Math.floor(now.getTime() / 1000) + TOKEN_LIFETIME_S,
		sub: keys.subject,
	})}`;
	const signature = await webcrypto.subtle.sign(
		{ hash: "SHA-256", name: "ECDSA" },
		key,
		Buffer.from(unsigned)
	);
	return `vapid t=${unsigned}.${Buffer.from(signature).toString("base64url")}, k=${keys.publicKey.replaceAll("=", "")}`;
}

/** One header per push service is reused for hours (few services exist). */
const authorizations = new Map<string, { at: number; header: string }>();

async function authorizationFor(
	endpoint: string,
	keys: VapidKeys
): Promise<string> {
	const { origin } = new URL(endpoint);
	const cacheKey = `${keys.publicKey} ${origin}`;
	const cached = authorizations.get(cacheKey);
	if (cached && Date.now() - cached.at < TOKEN_REUSE_MS) {
		return cached.header;
	}
	const header = await vapidAuthorization(origin, keys);
	if (authorizations.size >= 100) {
		authorizations.clear();
	}
	authorizations.set(cacheKey, { at: Date.now(), header });
	return header;
}

export interface WebPushTarget {
	auth: string;
	endpoint: string;
	p256dh: string;
}

/** `gone`: the browser dropped the subscription, forget it. */
export type WebPushResult = "failed" | "gone" | "sent";

export type WebPushFetch = (
	url: string,
	init: RequestInit
) => Promise<Pick<Response, "status">>;

/** Post one message to one browser. Never throws. */
export async function sendWebPush(
	target: WebPushTarget,
	message: WebPushMessage,
	keys: VapidKeys,
	send: WebPushFetch = fetch
): Promise<WebPushResult> {
	if (!isWebPushEndpoint(target.endpoint)) {
		return "gone";
	}
	try {
		const plaintext = Buffer.from(JSON.stringify(message));
		if (plaintext.length > WEB_PUSH_MAX_BYTES) {
			return "failed";
		}
		const { status } = await send(target.endpoint, {
			body: new Uint8Array(encryptWebPush(plaintext, target)),
			headers: {
				Authorization: await authorizationFor(target.endpoint, keys),
				"Content-Encoding": "aes128gcm",
				"Content-Type": "application/octet-stream",
				TTL: String(WEB_PUSH_TTL_SECONDS),
				Urgency: message.kind === "show" ? "high" : "normal",
			},
			method: "POST",
			redirect: "error",
			signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
		});
		if (status === 404 || status === 410) {
			return "gone";
		}
		if (status >= 200 && status < 300) {
			return "sent";
		}
		// The endpoint itself is a secret: only its host is logged.
		log.warn({
			action: "webpush.refused",
			host: new URL(target.endpoint).host,
			status,
		});
		return "failed";
	} catch (error) {
		log.warn({ action: "webpush.failed", error: errorMessage(error) });
		return "failed";
	}
}

/** Run `work` over `items`, a bounded number at a time. */
export async function inBatches<T>(
	items: T[],
	work: (item: T) => Promise<unknown>
): Promise<void> {
	for (let i = 0; i < items.length; i += SEND_CONCURRENCY) {
		// biome-ignore lint/performance/noAwaitInLoops: bounded concurrency
		await Promise.all(items.slice(i, i + SEND_CONCURRENCY).map(work));
	}
}
