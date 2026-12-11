// biome-ignore-all lint/style/noExcessiveClassesPerFile: the seed runtime and the error it throws for failed API calls
// Seed runtime: drives the real API in-process (`createApp().request`) as
// seeded users, so every row is written by the same routes/services the web
// and mobile clients use (validation, idempotency, ledger, notifications,
// activity, audit logs).
import { createHash } from "node:crypto";

import type { App } from "../../app";

export interface SeedUser {
	/** `Cookie` header for this user's seed session. */
	cookie: string;
	/** Better Auth user id. */
	id: string;
	/** Stable seed key, e.g. "root", "u07". */
	key: string;
	name: string;
	role: "user" | "mod" | "admin" | "root";
	steamId: string;
}

export class SeedApiError extends Error {
	readonly body: unknown;
	readonly code: string;
	readonly status: number;
	constructor(method: string, path: string, status: number, body: unknown) {
		const code =
			(body as { error?: { code?: string } } | null)?.error?.code ?? "UNKNOWN";
		const message =
			(body as { error?: { message?: string } } | null)?.error?.message ?? "";
		super(`${method} ${path} → ${status} ${code} ${message}`.trim());
		this.name = "SeedApiError";
		this.status = status;
		this.code = code;
		this.body = body;
	}
}

/** Deterministic PRNG: sha256(label:counter) → [0, 1). */
export function rng(label: string) {
	let counter = 0;
	const next = () => {
		counter += 1;
		return (
			createHash("sha256")
				.update(`${label}:${counter}`)
				.digest()
				.readUInt32LE(0) / 4_294_967_296
		);
	};
	const int = (min: number, maxInclusive: number) =>
		min + Math.floor(next() * (maxInclusive - min + 1));
	const pick = <T>(items: readonly T[]): T => {
		const item = items[Math.floor(next() * items.length)];
		if (item === undefined) {
			throw new Error("pick() from an empty list");
		}
		return item;
	};
	const sample = <T>(items: readonly T[], n: number): T[] => {
		const copy = [...items];
		for (let i = copy.length - 1; i > 0; i -= 1) {
			const j = Math.floor(next() * (i + 1));
			[copy[i], copy[j]] = [copy[j] as T, copy[i] as T];
		}
		return copy.slice(0, n);
	};
	return { chance: (p: number) => next() < p, int, next, pick, sample };
}
export type Rng = ReturnType<typeof rng>;

/** Deterministic UUID v4-shaped Idempotency-Key for a seed action label. */
export function seedKey(label: string): string {
	const h = createHash("sha256").update(`hype-seed:${label}`).digest("hex");
	// RFC 4122 variant nibble: 8, 9, a or b.
	const variant = "89ab"[Number.parseInt(h[16] ?? "0", 16) % 4];
	return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const MUTATIONS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface CallOptions {
	/** Extra request headers (e.g. a game-server bearer token). */
	headers?: Record<string, string>;
	/** Idempotency-Key label (deterministic); defaults to method+path+body. */
	key?: string;
	/** Status codes that are returned instead of thrown. */
	ok?: number[];
}

export class Seeder {
	readonly app: App;
	readonly origin: string;
	readonly onRateLimited: () => Promise<void>;
	readonly users = new Map<string, SeedUser>();
	readonly verbose: boolean;
	private calls = 0;

	constructor(opts: {
		app: App;
		origin: string;
		onRateLimited: () => Promise<void>;
		verbose: boolean;
	}) {
		this.app = opts.app;
		this.origin = opts.origin;
		this.onRateLimited = opts.onRateLimited;
		this.verbose = opts.verbose;
	}

	/** Absolute URL of a placeholder served by the web app (apps/web/public/demo). */
	asset(path: string): string {
		return `${this.origin}/demo/${path}`;
	}

	get callCount() {
		return this.calls;
	}

	user(key: string): SeedUser {
		const user = this.users.get(key);
		if (!user) {
			throw new Error(`Unknown seed user "${key}"`);
		}
		return user;
	}

	/** Every seeded user with role "user" (not staff), in key order. */
	get players(): SeedUser[] {
		return [...this.users.values()].filter((u) => u.role === "user");
	}

	get all(): SeedUser[] {
		return [...this.users.values()];
	}

	// biome-ignore lint/style/useThisInClassMethods: part of the context API the seed steps call as ctx.log
	log(...args: unknown[]) {
		console.log("  ", ...args);
	}

	/** Raw call: returns status + parsed body (never throws on HTTP errors). */
	async request(
		as: SeedUser | null,
		method: string,
		path: string,
		body?: unknown,
		opts: CallOptions = {}
	): Promise<{ body: unknown; status: number }> {
		const headers: Record<string, string> = {
			origin: this.origin,
			...opts.headers,
		};
		if (as) {
			headers.cookie = as.cookie;
		}
		if (body !== undefined) {
			headers["content-type"] = "application/json";
		}
		if (MUTATIONS.has(method)) {
			headers["idempotency-key"] = seedKey(
				opts.key ??
					`${as?.key ?? "anon"}:${method}:${path}:${JSON.stringify(body ?? null)}`
			);
		}
		const url = path.startsWith("/api/") ? path : `/api${path}`;
		for (let attempt = 0; ; attempt += 1) {
			this.calls += 1;
			const res = await this.app.request(url, {
				body: body === undefined ? undefined : JSON.stringify(body),
				headers,
				method,
			});
			const text = await res.text();
			let parsed: unknown = text;
			try {
				parsed = text ? JSON.parse(text) : null;
			} catch {
				// Non-JSON body (RSS, HTML) — keep the text.
			}
			if (res.status === 429 && attempt < 5) {
				await this.onRateLimited();
				const retry = Number(res.headers.get("retry-after") ?? "1");
				if (attempt > 0) {
					await sleep(Math.min(retry, 5) * 1000);
				}
				continue;
			}
			if (res.status === 409 && attempt < 5) {
				const code = (parsed as { error?: { code?: string } } | null)?.error
					?.code;
				if (code === "IN_PROGRESS") {
					await sleep(500);
					continue;
				}
			}
			if (this.verbose) {
				console.log(`    ${method} ${url} → ${res.status}`);
			}
			return { body: parsed, status: res.status };
		}
	}

	/** Call and return the JSON body; throws `SeedApiError` on non-2xx (unless listed in `ok`). */
	async call<T = Record<string, unknown>>(
		as: SeedUser | null,
		method: string,
		path: string,
		body?: unknown,
		opts: CallOptions = {}
	): Promise<T> {
		const res = await this.request(as, method, path, body, opts);
		if (res.status >= 400 && !opts.ok?.includes(res.status)) {
			throw new SeedApiError(method, path, res.status, res.body);
		}
		return res.body as T;
	}

	/** Run a registered job now (same code path as cron / POST /api/jobs/:name/run). */
	async runJob(name: string): Promise<void> {
		const { jobs, runJob } = await import("../../jobs/index");
		const job = jobs.find((j) => j.name === name);
		if (!job) {
			throw new Error(`Unknown job ${name}`);
		}
		const res = await runJob(job, "manual");
		if (res.ran && res.status === "error") {
			this.log(`! job ${name}: ${res.error}`);
		}
	}

	/** Like `call`, but logs and swallows API errors (best-effort extras). */
	async attempt<T = Record<string, unknown>>(
		as: SeedUser | null,
		method: string,
		path: string,
		body?: unknown,
		opts: CallOptions = {}
	): Promise<T | null> {
		try {
			return await this.call<T>(as, method, path, body, opts);
		} catch (error) {
			if (error instanceof SeedApiError) {
				const details = (error.body as { error?: { details?: unknown } } | null)
					?.error?.details;
				this.log(
					`! ${error.message}${details ? ` ${JSON.stringify(details).slice(0, 300)}` : ""}`
				);
				return null;
			}
			throw error;
		}
	}
}

/** `Date` `days` (fractional ok) before/after now. */
export const daysAgo = (days: number, from = Date.now()) =>
	new Date(from - days * 86_400_000);
export const daysFromNow = (days: number, from = Date.now()) =>
	new Date(from + days * 86_400_000);
