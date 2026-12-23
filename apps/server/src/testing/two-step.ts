// The person's side of two-step sign-in for the suites: an authenticator app
// that reads the key, and a passkey made in software (ES256, no attestation).
// Test-only; import it after DATABASE_URL is set.
import {
	createHash,
	createSign,
	generateKeyPairSync,
	type KeyObject,
	randomBytes,
} from "node:crypto";
import type { AppSetup, TwoStepChanged } from "@hype/contracts/two-step";
import { TWO_STEP_POLICY_ID, TwoStepPolicyModel } from "@hype/db";
import { isoCBOR } from "@simplewebauthn/server/helpers";

import { forgetStaffPolicy } from "../services/two-step/policy";
import { totpCode, totpStep } from "../services/two-step/totp";
import type { TestCall } from "./test-client";

type Cbor = Parameters<typeof isoCBOR.encode>[0];

const DAY_MS = 86_400_000;
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const API = "/api/core/two-step";

/** Switch the rule on, since yesterday. */
export async function switchRuleOn(
	enforceAt = new Date(Date.now() - DAY_MS)
): Promise<void> {
	await TwoStepPolicyModel.updateOne(
		{ _id: TWO_STEP_POLICY_ID },
		{ $set: { enforceAt } },
		{ upsert: true }
	);
	forgetStaffPolicy();
}

export async function switchRuleOff(): Promise<void> {
	await TwoStepPolicyModel.deleteMany({});
	forgetStaffPolicy();
}

/** The bytes of the key an authenticator app is given. */
export function readKey(key: string): Buffer {
	let bits = "";
	for (const letter of key.replaceAll(" ", "")) {
		bits += BASE32.indexOf(letter).toString(2).padStart(5, "0");
	}
	const bytes: number[] = [];
	for (let i = 0; i + 8 <= bits.length; i += 8) {
		bytes.push(Number.parseInt(bits.slice(i, i + 8), 2));
	}
	return Buffer.from(bytes);
}

/** What the app shows now; `ahead` = the code after this one. */
export const appCode = (secret: Uint8Array, ahead = 0): string =>
	totpCode(secret, totpStep(Date.now()) + ahead);

async function answer<T>(pending: Promise<Response>): Promise<T> {
	const res = await pending;
	const text = await res.text();
	if (!res.ok) {
		throw new Error(`two-step setup answered ${res.status}: ${text}`);
	}
	return JSON.parse(text) as T;
}

/** Set up an authenticator app; the first method brings recovery codes. */
export async function setUpApp(
	call: TestCall,
	user: { cookie: string }
): Promise<{ recoveryCodes: string[]; secret: Buffer }> {
	const setup = await answer<AppSetup>(
		call("POST", `${API}/app/start`, { user })
	);
	const secret = readKey(setup.key);
	const { recoveryCodes } = await answer<TwoStepChanged>(
		call("POST", `${API}/app/verify`, {
			body: { code: appCode(secret) },
			user,
		})
	);
	return { recoveryCodes: recoveryCodes ?? [], secret };
}

const sha256 = (data: Uint8Array | string) =>
	createHash("sha256").update(data).digest();
const b64 = (data: Uint8Array | string) =>
	Buffer.from(data).toString("base64url");

const USER_PRESENT = 0x01;
const USER_VERIFIED = 0x04;
const HAS_CREDENTIAL = 0x40;

/** A passkey kept in memory, answering prompts the way a browser does. */
export class SoftPasskey {
	readonly id = randomBytes(16);
	private count = 0;
	private readonly key: KeyObject;
	private readonly cose: Uint8Array;
	private readonly origin: string;

	constructor(origin: string) {
		this.origin = origin;
		const pair = generateKeyPairSync("ec", { namedCurve: "P-256" });
		this.key = pair.privateKey;
		const { x = "", y = "" } = pair.publicKey.export({ format: "jwk" });
		this.cose = isoCBOR.encode(
			new Map<string | number, Cbor>([
				[1, 2],
				[3, -7],
				[-1, 1],
				[-2, new Uint8Array(Buffer.from(x, "base64url"))],
				[-3, new Uint8Array(Buffer.from(y, "base64url"))],
			])
		);
	}

	private clientData(type: string, challenge: string) {
		return JSON.stringify({
			challenge,
			crossOrigin: false,
			origin: this.origin,
			type,
		});
	}

	private authData(extra: Uint8Array = new Uint8Array()) {
		this.count += 1;
		const counter = Buffer.alloc(4);
		counter.writeUInt32BE(this.count);
		const flags =
			USER_PRESENT + USER_VERIFIED + (extra.length > 0 ? HAS_CREDENTIAL : 0);
		return Buffer.concat([
			sha256(new URL(this.origin).hostname),
			Buffer.from([flags]),
			counter,
			extra,
		]);
	}

	/** The answer to `/passkeys/options`. */
	create(options: { challenge: string }) {
		const length = Buffer.alloc(2);
		length.writeUInt16BE(this.id.length);
		const authData = this.authData(
			Buffer.concat([Buffer.alloc(16), length, this.id, this.cose])
		);
		const attestation = isoCBOR.encode(
			new Map<string | number, Cbor>([
				["fmt", "none"],
				["attStmt", new Map<string | number, Cbor>()],
				["authData", new Uint8Array(authData)],
			])
		);
		return {
			clientExtensionResults: {},
			id: b64(this.id),
			rawId: b64(this.id),
			response: {
				attestationObject: b64(attestation),
				clientDataJSON: b64(
					this.clientData("webauthn.create", options.challenge)
				),
				transports: ["internal"],
			},
			type: "public-key",
		};
	}

	/** The answer to `/confirm/options`. */
	get(options: { challenge: string }) {
		const clientData = this.clientData("webauthn.get", options.challenge);
		const authData = this.authData();
		const signature = createSign("sha256")
			.update(Buffer.concat([authData, sha256(clientData)]))
			.sign(this.key);
		return {
			clientExtensionResults: {},
			id: b64(this.id),
			rawId: b64(this.id),
			response: {
				authenticatorData: b64(authData),
				clientDataJSON: b64(clientData),
				signature: b64(signature),
			},
			type: "public-key",
		};
	}
}

/** Ask for a prompt and answer it with `passkey`. */
export async function addSoftPasskey(
	call: TestCall,
	user: { cookie: string },
	passkey: SoftPasskey,
	name = "Laptop"
): Promise<TwoStepChanged> {
	const options = await answer<{ challenge: string }>(
		call("POST", `${API}/passkeys/options`, { user })
	);
	return await answer<TwoStepChanged>(
		call("POST", `${API}/passkeys`, {
			body: { name, response: passkey.create(options) },
			user,
		})
	);
}

export async function confirmWithPasskey(
	call: TestCall,
	user: { cookie: string },
	passkey: SoftPasskey,
	action: string | null = null
): Promise<Response> {
	const options = await answer<{ challenge: string }>(
		call("POST", `${API}/confirm/options`, { user })
	);
	return await call("POST", `${API}/confirm`, {
		body: { action, kind: "passkey", response: passkey.get(options) },
		user,
	});
}
