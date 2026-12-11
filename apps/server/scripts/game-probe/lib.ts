// biome-ignore-all lint/style/noExcessiveClassesPerFile: one script's shared plumbing; every probe step uses the install session and the check recorder together
// Shared plumbing of the Game API v1 protocol probe (see ./index.ts):
// a seeded PRNG + generators, an HTTP client that records every call, a
// plugin-like install (installId, per-install seq, per-player chains,
// connection-scoped sessions) and the property/finding recorder.
import { createHash, randomUUID } from "node:crypto";

/* ------------------------------------ rng ------------------------------------ */

/** Deterministic per seed: SHA-256 of `<seed>:<counter>` (no bitwise ops; fast enough here). */
export function makeRng(seed: number) {
	let counter = 0;
	const next = () => {
		counter += 1;
		const digest = createHash("sha256").update(`${seed}:${counter}`).digest();
		return digest.readUInt32BE(0) / 4_294_967_296;
	};
	const int = (min: number, max: number) =>
		min + Math.floor(next() * (max - min + 1));
	const pick = <T>(list: readonly T[]): T =>
		list[Math.floor(next() * list.length)] as T;
	const bool = (p = 0.5) => next() < p;
	const shuffle = <T>(list: readonly T[]): T[] => {
		const out = [...list];
		for (let i = out.length - 1; i > 0; i -= 1) {
			const j = Math.floor(next() * (i + 1));
			[out[i], out[j]] = [out[j] as T, out[i] as T];
		}
		return out;
	};
	return { bool, int, next, pick, shuffle };
}
export type Rng = ReturnType<typeof makeRng>;

/* -------------------------------- generators --------------------------------- */

/** Strings that historically break parsers, sanitizers, BSON or log sinks. */
export const NASTY_STRINGS: readonly string[] = [
	"",
	" ",
	"\u0000",
	"a\u0000b",
	"\u0000\u0000\u0000\u0000",
	"‮evil‬",
	"﻿bom",
	"​‌‍",
	"\uD800", // lone high surrogate
	"\uDC00x", // lone low surrogate
	"😀".repeat(64),
	"𝕏".repeat(300),
	"Z͓͔͑͒".repeat(40),
	"{red}FAKE SYSTEM MESSAGE{default}",
	"%s%s%s%n%d",
	"\r\nInjected: header",
	"<script>alert(1)</script>",
	"$where",
	"a.b.c",
	"__proto__",
	"constructor",
	"\u007F\u0001\u001B[31m",
	"x".repeat(5000),
	"é".normalize("NFD"),
];

export const NASTY_KEYS: readonly string[] = [
	"\u0000",
	"a\u0000",
	"$gt",
	"$where",
	"a.b",
	".",
	"",
	"__proto__",
	"constructor",
	"\uD800",
];

/** A random JSON-ish value (bounded size). */
export function randomJson(rng: Rng, depth = 0): unknown {
	const roll = rng.int(0, depth > 3 ? 5 : 8);
	switch (roll) {
		case 0:
			return null;
		case 1:
			return rng.bool();
		case 2:
			return rng.pick([
				0,
				-0,
				-1,
				1.5,
				2 ** 31,
				2 ** 53,
				2 ** 53 + 2,
				-(2 ** 63),
				1e308,
				-1e308,
				Number.MAX_SAFE_INTEGER,
				Number.MIN_SAFE_INTEGER,
				4_102_444_801,
			]);
		case 3:
			return rng.pick(NASTY_STRINGS);
		case 4:
			return rng.int(-1000, 1000);
		case 5:
			return randomUUID();
		case 6:
			return Array.from({ length: rng.int(0, 4) }, () =>
				randomJson(rng, depth + 1)
			);
		default: {
			const obj: Record<string, unknown> = {};
			for (let i = rng.int(0, 4); i > 0; i -= 1) {
				const key = rng.bool(0.3)
					? rng.pick(NASTY_KEYS)
					: rng.pick(["a", "data", "n", "payload", "type", "id", "seq"]);
				obj[key] = randomJson(rng, depth + 1);
			}
			return obj;
		}
	}
}

/** `{"a":{"a":…}}` nested `depth` levels (as text: JSON.stringify would recurse). */
export function nestedJsonText(depth: number, leaf = "1"): string {
	return `${'{"a":'.repeat(depth)}${leaf}${"}".repeat(depth)}`;
}

export function nestedObject(depth: number): Record<string, unknown> {
	let v: Record<string, unknown> = { leaf: 1 };
	for (let i = 0; i < depth; i += 1) {
		v = { a: v };
	}
	return v;
}

/* --------------------------------- steam ids --------------------------------- */

const STEAM_BASE = 76_561_198_000_000_000n;
let steamCounter = BigInt(Math.floor(Math.random() * 1_000_000_000));

/** Fresh individual SteamID64 (never reused inside one run). */
export function freshSteamId(): string {
	steamCounter += 1n;
	return String(STEAM_BASE + steamCounter);
}

export const BAD_STEAM_IDS = [
	"0",
	"76561197960265728", // one below the individual range
	"76561202255233024", // one above
	"7656119800000000a",
	"-76561198000000001",
	"765611980000000011",
	"76561198000000001%00",
	"STEAM_0:1:1",
	"[U:1:1]",
	"%2e%2e%2fadmin",
	"😀",
];

/* ------------------------------------ http ----------------------------------- */

export interface CallRecord {
	method: string;
	ms: number;
	path: string;
	prop: string;
	status: number;
}

export interface ServerError {
	method: string;
	path: string;
	prop: string;
	request: string;
	response: string;
	status: number;
}

export interface Probe {
	baseUrl: string;
	calls: CallRecord[];
	serverErrors: ServerError[];
}

export interface HttpResult<T = unknown> {
	/** Parsed JSON body; null when the response was not JSON. */
	body: T | null;
	headers: Headers;
	status: number;
	text: string;
}

let ipCounter = 1;
/** A distinct client IP per caller (TRUSTED_PROXY_HOPS=1 trusts X-Forwarded-For). */
export function nextIp(): string {
	ipCounter += 1;
	const octet = (shift: number) => Math.floor(ipCounter / 256 ** shift) % 256;
	return `10.${octet(2)}.${octet(1)}.${octet(0)}`;
}

export async function http<T = unknown>(
	probe: Probe,
	prop: string,
	method: string,
	path: string,
	options: {
		body?: RequestInit["body"];
		headers?: Record<string, string>;
		ip?: string;
		json?: unknown;
		token?: string | null;
	} = {}
): Promise<HttpResult<T>> {
	const headers: Record<string, string> = {
		"x-forwarded-for": options.ip ?? "10.250.0.1",
		...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
		...(options.json === undefined
			? {}
			: { "content-type": "application/json" }),
		...(options.headers ?? {}),
	};
	const body =
		options.json === undefined
			? (options.body ?? undefined)
			: JSON.stringify(options.json);
	const started = performance.now();
	let status = 0;
	let text = "";
	let resHeaders = new Headers();
	try {
		const res = await fetch(`${probe.baseUrl}${path}`, {
			body: method === "GET" || method === "HEAD" ? undefined : body,
			headers,
			method,
			// biome-ignore lint/suspicious/noExplicitAny: Bun accepts duplex for streamed bodies
			...(body instanceof ReadableStream ? ({ duplex: "half" } as any) : {}),
		});
		({ headers: resHeaders, status } = res);
		text = await res.text();
	} catch (error) {
		status = -1;
		text = String(error);
	}
	probe.calls.push({
		method,
		ms: Math.round(performance.now() - started),
		path: path.slice(0, 120),
		prop,
		status,
	});
	if (status >= 500 || status === -1) {
		let req = "";
		if (typeof body === "string") {
			req = body;
		} else if (body) {
			req = `<${typeof body}>`;
		}
		probe.serverErrors.push({
			method,
			path: path.slice(0, 200),
			prop,
			request: req.slice(0, 600),
			response: text.slice(0, 600),
			status,
		});
	}
	let parsed: unknown = null;
	try {
		parsed = text ? JSON.parse(text) : null;
	} catch {
		parsed = null;
	}
	return { body: parsed as T, headers: resHeaders, status, text };
}

/* ---------------------------------- install ---------------------------------- */

export interface Envelope {
	id: string;
	occurredAt: number;
	payload: Record<string, unknown>;
	prevSeq: number | null;
	seq: number;
	sessionId: string | null;
	steamId: string | null;
	type: string;
	v: number;
}

export interface EventResult {
	code?: string;
	id: string;
	message?: string;
	original?: string;
	result?: unknown;
	retryAfterMs?: number;
	status: "applied" | "duplicate" | "rejected" | "retry" | "expired";
}

export interface BatchResponse {
	results: EventResult[];
	seqFloor?: number;
	serverTime: number;
}

/** Plugin-side state of one install (titan-api's SQLite outbox, simplified). */
export class Install {
	bootId = randomUUID();
	readonly chain = new Map<string, number>();
	readonly installId: string;
	map = "pl_probe";
	nextSeq = 1;
	pluginVersion = "probe-1";
	readonly sessions = new Map<string, string>();

	constructor(installId: string = randomUUID()) {
		this.installId = installId;
	}

	id(seq: number): string {
		return `${this.installId}:${seq}`;
	}

	server() {
		return {
			bootId: this.bootId,
			installId: this.installId,
			map: this.map,
			pluginVersion: this.pluginVersion,
		};
	}

	/** Next envelope; a player event chains on the player's previous seq. */
	emit(
		type: string,
		steamId: string | null,
		payload: Record<string, unknown>,
		occurredAt = Math.floor(Date.now() / 1000)
	): Envelope {
		const seq = this.nextSeq;
		this.nextSeq += 1;
		const key = steamId ?? `server:${type}`;
		const prevSeq = this.chain.get(key) ?? null;
		this.chain.set(key, seq);
		let sessionId: string | null = null;
		if (steamId) {
			if (type === "session.start") {
				sessionId = this.id(seq);
				this.sessions.set(steamId, sessionId);
				payload.sessionId = sessionId;
			} else {
				sessionId = this.sessions.get(steamId) ?? null;
			}
		}
		return {
			id: this.id(seq),
			occurredAt,
			payload,
			prevSeq,
			seq,
			sessionId,
			steamId,
			type,
			v: 1,
		};
	}

	batch(events: unknown[]) {
		return { events, server: this.server() };
	}
}

/* --------------------------------- recorder ---------------------------------- */

export interface Check {
	detail?: unknown;
	name: string;
	ok: boolean;
	prop: string;
}

export class Recorder {
	readonly checks: Check[] = [];
	readonly notes: { detail: unknown; name: string; prop: string }[] = [];

	check(prop: string, name: string, ok: boolean, detail?: unknown): boolean {
		this.checks.push({ detail, name, ok, prop });
		const tag = ok ? "ok  " : "FAIL";
		const extra =
			!ok && detail !== undefined
				? ` ${JSON.stringify(detail).slice(0, 400)}`
				: "";
		console.log(`  [${tag}] ${prop}: ${name}${extra}`);
		return ok;
	}

	/** An observation worth reporting that is not a pass/fail property. */
	note(prop: string, name: string, detail: unknown): void {
		this.notes.push({ detail, name, prop });
		console.log(
			`  [note] ${prop}: ${name} ${JSON.stringify(detail).slice(0, 400)}`
		);
	}
}

export const sleep = (ms: number) =>
	new Promise<void>((resolve) => setTimeout(resolve, ms));

export const TERMINAL = new Set([
	"applied",
	"rejected",
	"expired",
	"duplicate",
]);
