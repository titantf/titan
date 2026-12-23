// Who may send new TF2 item data (#1404): one workflow of ours on main, and
// nothing else. GitHub signs a short-lived token (OIDC) for each run; no
// secret is stored on either side. The token must carry GitHub's signature
// and name our repository, the main branch and that one workflow file.
//
// Fails closed: no key, a failed key download, a missing claim or anything
// unexpected is a refusal. Nothing of the token is ever logged or answered.

import { TF2_DATA_AUDIENCE } from "@hype/contracts/tf2-items/data-api";
import { decode, verifyWithJwks } from "hono/jwt";
import { z } from "zod";

import { logEvent } from "../../../lib/request-log";

export const GITHUB_ISSUER = "https://token.actions.githubusercontent.com";
const KEYS_URL = `${GITHUB_ISSUER}/.well-known/jwks`;
export const JOB_REPOSITORY = "titantf/titan";
export const JOB_REF = "refs/heads/main";
export const JOB_WORKFLOW = `${JOB_REPOSITORY}/.github/workflows/tf2-data.yml@${JOB_REF}`;

const KEYS_TTL_MS = 60 * 60_000;
/** A made-up key id makes the server ask GitHub at most this often. */
const KEYS_RETRY_MS = 60_000;
const FETCH_TIMEOUT_MS = 5000;
const MAX_KEYS_TEXT = 100_000;
/** GitHub's tokens are about 2 KB. */
const MAX_TOKEN_LENGTH = 8192;
const CLOCK_SKEW_SECONDS = 60;
const BEARER = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/;

const keySchema = z.object({
	alg: z.literal("RS256"),
	e: z.string(),
	kid: z.string().min(1),
	kty: z.literal("RSA"),
	n: z.string(),
});
export type JobKey = z.infer<typeof keySchema>;
const keySetSchema = z.object({ keys: z.array(z.unknown()).max(100) });

/** Every claim must be there: the JWT library lets a missing `exp` pass. */
const claimsSchema = z.object({
	aud: z.literal(TF2_DATA_AUDIENCE),
	exp: z.number(),
	iat: z.number(),
	iss: z.literal(GITHUB_ISSUER),
	ref: z.literal(JOB_REF),
	repository: z.literal(JOB_REPOSITORY),
	workflow_ref: z.literal(JOB_WORKFLOW),
});

export type FetchJobKeys = () => Promise<unknown>;

async function fetchGithubKeys(): Promise<unknown> {
	const response = await fetch(KEYS_URL, {
		headers: { accept: "application/json" },
		redirect: "error",
		signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
	});
	if (!response.ok) {
		throw new Error(`GitHub's keys answered HTTP ${response.status}`);
	}
	const text = await response.text();
	if (text.length > MAX_KEYS_TEXT) {
		throw new Error("GitHub's keys are larger than expected");
	}
	return JSON.parse(text);
}

/** The usable keys of a key set; other sorts of key are left out. */
function readKeys(raw: unknown): JobKey[] {
	return keySetSchema.parse(raw).keys.flatMap((key) => {
		const parsed = keySchema.safeParse(key);
		return parsed.success ? [parsed.data] : [];
	});
}

export interface JobTokenOptions {
	fetchKeys?: FetchJobKeys;
	now?: () => number;
}

/** A check of the `Authorization` header: true only for the job's own token. */
export function createJobTokenCheck({
	fetchKeys = fetchGithubKeys,
	now = Date.now,
}: JobTokenOptions = {}): (header: string | undefined) => Promise<boolean> {
	let keys: JobKey[] = [];
	let loadedAt = Number.NEGATIVE_INFINITY;
	let triedAt = Number.NEGATIVE_INFINITY;
	let pending: Promise<JobKey[]> | null = null;

	async function load(): Promise<JobKey[]> {
		triedAt = now();
		try {
			keys = readKeys(await fetchKeys());
			loadedAt = now();
			return keys;
		} finally {
			pending = null;
		}
	}

	async function keyFor(kid: string): Promise<JobKey | undefined> {
		const fresh = now() - loadedAt < KEYS_TTL_MS;
		const known = fresh ? keys.find((key) => key.kid === kid) : undefined;
		if (known) {
			return known;
		}
		if (!pending && now() - triedAt < KEYS_RETRY_MS) {
			return;
		}
		pending ??= load();
		return (await pending).find((key) => key.kid === kid);
	}

	return async (header) => {
		if (!header || header.length > MAX_TOKEN_LENGTH) {
			return false;
		}
		const token = BEARER.exec(header)?.[1];
		if (!token) {
			return false;
		}
		let kid: unknown;
		try {
			({ kid } = decode(token).header);
		} catch {
			return false;
		}
		if (typeof kid !== "string") {
			return false;
		}
		let key: JobKey | undefined;
		try {
			key = await keyFor(kid);
		} catch (error) {
			logEvent("error", { action: "tf2_data.keys_failed" }, error);
			return false;
		}
		if (!key) {
			return false;
		}
		try {
			const payload = await verifyWithJwks(token, {
				allowedAlgorithms: ["RS256"],
				keys: [key],
				verification: {
					aud: TF2_DATA_AUDIENCE,
					// Checked below, with room for a clock a little behind GitHub's.
					iat: false,
					iss: GITHUB_ISSUER,
				},
			});
			const claims = claimsSchema.safeParse(payload);
			const seconds = now() / 1000;
			return (
				claims.success &&
				claims.data.exp > seconds &&
				claims.data.iat <= seconds + CLOCK_SKEW_SECONDS
			);
		} catch {
			// The library's error holds the whole token, so it goes nowhere.
			return false;
		}
	};
}

let check: ReturnType<typeof createJobTokenCheck> | undefined;

/** True when the header is the token of a run of our item data workflow. */
export function isItemDataJob(header: string | undefined): Promise<boolean> {
	check ??= createJobTokenCheck();
	return check(header);
}

/** TEST ONLY: keys of the test's own (undefined = GitHub's again). */
export function setJobKeys(fetchKeys: FetchJobKeys | undefined): void {
	check = fetchKeys ? createJobTokenCheck({ fetchKeys }) : undefined;
}
