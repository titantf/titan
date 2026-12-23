// Tokens like the ones GitHub signs for a workflow run, signed with a key
// made for the test. Test-only; never imported by the app.
import { sign } from "hono/jwt";

const LIFETIME_SECONDS = 300;

export type Claims = Record<string, unknown>;

export interface Signer {
	/** The public half, as GitHub lists its keys. */
	publicKey: Record<string, unknown>;
	sign: (claims: Claims) => Promise<string>;
}

export async function createSigner(kid: string): Promise<Signer> {
	const pair = await crypto.subtle.generateKey(
		{
			hash: "SHA-256",
			modulusLength: 2048,
			name: "RSASSA-PKCS1-v1_5",
			publicExponent: new Uint8Array([1, 0, 1]),
		},
		true,
		["sign", "verify"]
	);
	const { e, kty, n } = await crypto.subtle.exportKey("jwk", pair.publicKey);
	const own = await crypto.subtle.exportKey("jwk", pair.privateKey);
	const privateKey = { ...own, alg: "RS256", kid };
	return {
		publicKey: { alg: "RS256", e, kid, kty, n, use: "sig" },
		sign: (claims) => sign(claims, privateKey, "RS256"),
	};
}

/** The claims of a run of the item data workflow on main. */
export function jobClaims(): Claims {
	const now = Math.floor(Date.now() / 1000);
	return {
		aud: "https://titan.tf",
		exp: now + LIFETIME_SECONDS,
		iat: now - 1,
		iss: "https://token.actions.githubusercontent.com",
		ref: "refs/heads/main",
		repository: "titantf/titan",
		workflow_ref:
			"titantf/titan/.github/workflows/tf2-data.yml@refs/heads/main",
	};
}
