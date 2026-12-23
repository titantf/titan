// How second-step secrets are stored: the authenticator secret encrypted, the
// recovery codes as keyed hashes. Both keys come from the app secret, so a
// copy of the database alone opens nothing. Pure: the caller passes the secret.
import {
	createCipheriv,
	createDecipheriv,
	createHmac,
	hkdfSync,
	randomBytes,
	randomInt,
} from "node:crypto";
import {
	RECOVERY_CODE_ALPHABET,
	RECOVERY_CODE_COUNT,
	RECOVERY_CODE_HALF,
} from "@hype/contracts/two-step";

const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const VERSION = "v1";

const keyFor = (appSecret: string, use: string): Buffer =>
	Buffer.from(
		hkdfSync("sha256", appSecret, "", `titan-two-step:${use}`, KEY_BYTES)
	);

/** AES-256-GCM, bound to `userId`: a copied value does not open elsewhere. */
export function sealSecret(
	secret: Uint8Array,
	userId: string,
	appSecret: string
): string {
	const iv = randomBytes(IV_BYTES);
	const cipher = createCipheriv("aes-256-gcm", keyFor(appSecret, "app"), iv);
	cipher.setAAD(Buffer.from(userId));
	const sealed = Buffer.concat([cipher.update(secret), cipher.final()]);
	return `${VERSION}.${Buffer.concat([iv, cipher.getAuthTag(), sealed]).toString("base64url")}`;
}

/** The secret again; throws when the value was changed or moved. */
export function openSecret(
	sealed: string,
	userId: string,
	appSecret: string
): Buffer {
	const [version, body] = sealed.split(".");
	if (version !== VERSION || !body) {
		throw new Error("Unknown two-step secret format");
	}
	const bytes = Buffer.from(body, "base64url");
	const decipher = createDecipheriv(
		"aes-256-gcm",
		keyFor(appSecret, "app"),
		bytes.subarray(0, IV_BYTES),
		{ authTagLength: TAG_BYTES }
	);
	decipher.setAAD(Buffer.from(userId));
	decipher.setAuthTag(bytes.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
	return Buffer.concat([
		decipher.update(bytes.subarray(IV_BYTES + TAG_BYTES)),
		decipher.final(),
	]);
}

const randomHalf = (): string =>
	Array.from(
		{ length: RECOVERY_CODE_HALF },
		() => RECOVERY_CODE_ALPHABET[randomInt(RECOVERY_CODE_ALPHABET.length)]
	).join("");

/** One code to read and type: XXXXX-XXXXX, about 49 bits. */
export const newTypedCode = (): string => `${randomHalf()}-${randomHalf()}`;

/** Ten new codes, all different. */
export function newRecoveryCodes(): string[] {
	const codes = new Set<string>();
	while (codes.size < RECOVERY_CODE_COUNT) {
		codes.add(newTypedCode());
	}
	return [...codes];
}

const NOT_CODE = /[^A-Z0-9]/g;

/** What was typed, without spaces and dashes and in capitals. */
export const cleanRecoveryCode = (typed: string): string =>
	typed.toUpperCase().replace(NOT_CODE, "");

const hashTyped = (use: string, bound: string, typed: string, secret: string) =>
	createHmac("sha256", keyFor(secret, use))
		.update(`${bound}:${cleanRecoveryCode(typed)}`)
		.digest("base64url");

export const hashRecoveryCode = (
	typed: string,
	userId: string,
	appSecret: string
): string => hashTyped("recovery", userId, typed, appSecret);

/** The code of a setup email, bound to the account and the session. */
export const hashSetupCode = (
	typed: string,
	who: { sessionId: string; userId: string },
	appSecret: string
): string =>
	hashTyped("setup-email", `${who.userId}:${who.sessionId}`, typed, appSecret);
