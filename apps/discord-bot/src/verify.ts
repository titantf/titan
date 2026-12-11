// Discord interaction signature check (Ed25519 over `timestamp + raw body`).
// https://discord.com/developers/docs/interactions/overview#setting-up-an-endpoint-validating-security-request-headers
//
// Discord sends every interaction with X-Signature-Ed25519 and
// X-Signature-Timestamp. A request that does not verify against the
// application's public key must get a 401: Discord itself sends bad
// signatures when the endpoint URL is saved and refuses an endpoint that
// accepts them.

const HEX_RE = /^[0-9a-f]+$/iu;
const TIMESTAMP_RE = /^\d{1,12}$/u;
/** A timestamp further than this from now is refused (replay window). */
export const MAX_SKEW_SECONDS = 5 * 60;

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> | null {
	if (hex.length === 0 || hex.length % 2 !== 0 || !HEX_RE.test(hex)) {
		return null;
	}
	const out = new Uint8Array(hex.length / 2);
	for (let i = 0; i < out.length; i += 1) {
		out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
	}
	return out;
}

const keyCache = new Map<string, Promise<CryptoKey | null>>();

/** Import a 32-byte hex Ed25519 public key once per process (null when malformed). */
function publicKey(hex: string): Promise<CryptoKey | null> {
	let key = keyCache.get(hex);
	if (!key) {
		const raw = hexToBytes(hex);
		key =
			raw && raw.length === 32
				? crypto.subtle
						.importKey("raw", raw, { name: "Ed25519" }, false, ["verify"])
						.catch(() => null)
				: Promise.resolve(null);
		keyCache.set(hex, key);
	}
	return key;
}

export interface SignatureInput {
	body: string;
	nowSeconds?: number;
	publicKeyHex: string;
	signatureHex: string | null | undefined;
	timestamp: string | null | undefined;
}

/** True only for a fresh request signed by the application's key. */
export async function verifyDiscordSignature(
	input: SignatureInput
): Promise<boolean> {
	const { body, publicKeyHex, signatureHex, timestamp } = input;
	if (!(signatureHex && timestamp && TIMESTAMP_RE.test(timestamp))) {
		return false;
	}
	const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
	if (Math.abs(now - Number(timestamp)) > MAX_SKEW_SECONDS) {
		return false;
	}
	const signature = hexToBytes(signatureHex);
	if (signature?.length !== 64) {
		return false;
	}
	const key = await publicKey(publicKeyHex.trim());
	if (!key) {
		return false;
	}
	try {
		return await crypto.subtle.verify(
			{ name: "Ed25519" },
			key,
			signature,
			new TextEncoder().encode(timestamp + body)
		);
	} catch {
		return false;
	}
}
