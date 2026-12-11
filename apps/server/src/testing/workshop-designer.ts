// Shared harness of the Item Designer HTTP tests
// (routes/workshop/uploads.routes.test.ts, routes/workshop/designer.routes.test.ts):
// the real app, real sessions, the shared server test database, GridFS.
import { createHmac, randomUUID } from "node:crypto";

import { encodeWavPcm16, sineWave } from "@hype/contracts/wav";

import { SERVER_TEST_DB_URL } from "./db";
import { setTestEnv } from "./test-env";

setTestEnv({ DATABASE_URL: SERVER_TEST_DB_URL, JOBS_ENABLED: "false" });

/** `@hype/db`, loaded after the test database URL is set. */
export const db = await import("@hype/db");
const { ProfileModel } = db;
const { createApp } = await import("../app");
const { auth } = await import("../services");
const { ENV } = await import("../env.server");

export const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;

export interface TestUser {
	cookie: string;
	id: string;
	steamId: string;
}

let n = 0;

/** A signed-in user with a profile (20 gems: enough to submit). */
export async function makeUser(role = "user", gems = 20): Promise<TestUser> {
	n += 1;
	const steamId = `7656119811${String(1_000_000 + n)}`;
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: `${role}-${n}`,
			role,
		},
		{ method: "admin" }
	);
	await ProfileModel.create({
		gems,
		name: `${role}-${n}`,
		steamId,
		userId: user.id,
	});
	const session = await ctx.internalAdapter.createSession(user.id);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return {
		cookie: `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
		id: user.id,
		steamId,
	};
}

export interface Reply<T> {
	body: T;
	/** `error.code` of a failed call, else "". */
	code: string;
	res: Response;
	status: number;
}

async function reply<T>(res: Response): Promise<Reply<T>> {
	const text = await res.clone().text();
	let body: unknown = null;
	try {
		body = text ? JSON.parse(text) : null;
	} catch {
		// Not JSON (the audio stream).
	}
	const code =
		(body as { error?: { code?: string } } | null)?.error?.code ?? "";
	return { body: body as T, code, res, status: res.status };
}

/** A JSON call to `/api/workshop<path>` (mutations get a fresh Idempotency-Key). */
export async function call<T = Record<string, unknown>>(
	method: string,
	path: string,
	user: TestUser | null,
	body?: unknown,
	headers: Record<string, string> = {}
): Promise<Reply<T>> {
	const all: Record<string, string> = { origin: ORIGIN, ...headers };
	if (user) {
		all.cookie = user.cookie;
	}
	if (method !== "GET") {
		all["idempotency-key"] ??= randomUUID();
	}
	if (body !== undefined) {
		all["content-type"] = "application/json";
	}
	return reply<T>(
		await app.request(`/api/workshop${path}`, {
			body: body === undefined ? undefined : JSON.stringify(body),
			headers: all,
			method,
		})
	);
}

/** A sine tone as the designer's WAV: `seconds` long, `hz` makes files differ. */
export const tone = (seconds: number, hz = 440, rate = 44_100) =>
	encodeWavPcm16(sineWave(seconds, rate, hz), rate);

export interface Uploaded {
	bytes: number;
	durationMs: number;
	id: string;
	kind: string;
	sampleRate: number;
	sha256: string;
}

/** `POST /uploads/audio` as a multipart form. */
export async function upload(
	user: TestUser | null,
	bytes: Uint8Array<ArrayBuffer>,
	kind = "battle-call",
	key: string | null = randomUUID()
): Promise<Reply<Uploaded>> {
	const form = new FormData();
	form.set("kind", kind);
	form.set("file", new File([bytes], "cut.wav", { type: "audio/wav" }));
	const headers: Record<string, string> = { origin: ORIGIN };
	if (user) {
		headers.cookie = user.cookie;
	}
	if (key) {
		headers["idempotency-key"] = key;
	}
	return reply<Uploaded>(
		await app.request("/api/workshop/uploads/audio", {
			body: form,
			headers,
			method: "POST",
		})
	);
}

/** The same upload as raw bytes with a fixed boundary: byte-identical on a retry. */
export async function uploadRaw(
	user: TestUser,
	bytes: Uint8Array<ArrayBuffer>,
	kind: string,
	key: string
): Promise<Response> {
	const boundary = "----hype-test-boundary";
	const head = `--${boundary}\r\nContent-Disposition: form-data; name="kind"\r\n\r\n${kind}\r\n--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="cut.wav"\r\nContent-Type: audio/wav\r\n\r\n`;
	const body = Buffer.concat([
		Buffer.from(head),
		Buffer.from(bytes),
		Buffer.from(`\r\n--${boundary}--\r\n`),
	]);
	return await app.request("/api/workshop/uploads/audio", {
		body,
		headers: {
			"content-type": `multipart/form-data; boundary=${boundary}`,
			cookie: user.cookie,
			"idempotency-key": key,
			origin: ORIGIN,
		},
		method: "POST",
	});
}

/** A designed submission body: the designer's final step sends this. */
export const designed = (
	designer: Record<string, unknown>,
	extra: Record<string, unknown> = {}
) => ({
	creator: true,
	designer,
	itemName: "Test item",
	itemRarity: "Rare",
	title: "A designed item",
	type: "Item",
	...extra,
});

/** What the tests read of `GET /submissions/:id`. */
export interface DesignDetail {
	design: {
		color: string;
		dyeBlu: string;
		dyeRed: string;
		kind: string;
		tagAfterName: boolean;
		tagText: string;
	} | null;
	submission: { itemFunction: string; itemName: string; itemType: string };
}

const SUBMIT_LIMIT = /^workshop\.submit:/u;

/** `POST /submissions`. The 10 per hour submit limit is cleared first: these tests are not about it. */
export async function submitDesign(
	user: TestUser,
	body: Record<string, unknown>
): Promise<Reply<{ id: string }>> {
	await db.RateLimitModel.deleteMany({ key: SUBMIT_LIMIT });
	return await call<{ id: string }>("POST", "/submissions", user, body);
}

export const detailOf = async (id: string): Promise<DesignDetail> =>
	(await call<DesignDetail>("GET", `/submissions/${id}?view=0`, null)).body;

/** A PATCH as the normal form sends it: no colours, no `designer`. */
export const formEdit = (extra: Record<string, unknown> = {}) => ({
	changelog: { description: "", title: "Edited" },
	description: "Now with a description.",
	itemName: "Renamed",
	itemRarity: "Epic",
	title: "Edited title",
	type: "Item",
	...extra,
});

/** Upload a tone and submit it as a designed sound. Returns both ids. */
export async function submitSound(
	author: TestUser,
	kind = "battle-call",
	seconds = 1,
	hz = 440
): Promise<{ submissionId: string; uploadId: string }> {
	const up = await upload(author, tone(seconds, hz), kind);
	const created = await call<{ id: string }>(
		"POST",
		"/submissions",
		author,
		designed({ kind, uploadId: up.body.id }, { itemName: "Victory Fanfare!" })
	);
	if (up.status !== 201 || created.status !== 201) {
		throw new Error(
			`submitSound: upload ${up.status} ${up.code}, submission ${created.status} ${created.code}`
		);
	}
	return { submissionId: created.body.id, uploadId: up.body.id };
}

/** `GET /uploads/:id/audio` (raw response). */
export const listen = async (
	user: TestUser | null,
	id: string,
	query = "",
	headers: Record<string, string> = {}
): Promise<Response> =>
	await app.request(`/api/workshop/uploads/${id}/audio${query}`, {
		headers: { ...(user ? { cookie: user.cookie } : {}), ...headers },
		method: "GET",
	});
