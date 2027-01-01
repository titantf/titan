// Client IP resolution and the fixed-window rate limiter (MongoDB-backed or
// per process). Moved unchanged out of lib/http.ts, which re-exports it.
import { rateLimitSubjectIp, resolveClientIp } from "@hype/contracts/client-ip";
import { RateLimitModel } from "@hype/db";
import type { Context, MiddlewareHandler } from "hono";
import { getConnInfo } from "hono/bun";
import { createMiddleware } from "hono/factory";
import { ENV } from "../env.server";
import { HttpError } from "./errors";
import type { AppEnv } from "./http";
import { MemoryRateLimitStore } from "./memory-rate-limit";
import { shortLivedWrite } from "./short-lived-write";

/**
 * Client IP. Never the client-controlled leftmost `X-Forwarded-For` entry:
 * `CLIENT_IP_HEADER` (set by the edge) wins, else the `TRUSTED_PROXY_HOPS`-th
 * entry from the right, else the socket address. See
 * `@hype/contracts/client-ip`.
 */
export function getClientIp(c: Context): string {
	let socket: string | undefined;
	try {
		socket = getConnInfo(c).remote.address;
	} catch {
		socket = undefined;
	}
	return (
		resolveClientIp(c.req.raw.headers, socket, {
			header: ENV.CLIENT_IP_HEADER,
			hops: ENV.TRUSTED_PROXY_HOPS,
		}) ?? "unknown"
	);
}

/** Header the server sets (overwriting any client value) for Better Auth's IP tracking. */
export const CLIENT_IP_FORWARD_HEADER = "x-hype-client-ip";

export interface RateLimitOptions {
	/** Who is limited: signed-in user id (falls back to IP), IP, or custom. Default "user". */
	by?: "user" | "ip" | ((c: Context<AppEnv>) => string);
	/** How much of `max` this request takes. Default 1; 0 is not counted at all. */
	cost?: (c: Context<AppEnv>) => number | Promise<number>;
	/**
	 * `false`: a request that ends in an error is given back, so only what was
	 * done counts. Use `successLimit` (./success-limit), which also bounds how
	 * fast somebody can try. Default true.
	 */
	countRefused?: boolean;
	/** IPv6 bucket for IP subjects: /64 (default) or a stricter /56. */
	ipv6Prefix?: 56 | 64;
	/** Bucket name, e.g. "coinflip.create". */
	key: string;
	max: number;
	/** "mongo" (shared across instances, default) or "memory" (per process). */
	store?: "mongo" | "memory";
	windowMs: number;
}

/** Buckets of every `store: "memory"` limiter in this process. */
export const memoryRateLimits = new MemoryRateLimitStore();

/** One hit (or `cost` of them) on the shared (MongoDB) fixed window of `key`; also the Steam call budget's counter. */
export async function hitMongo(key: string, windowMs: number, cost = 1) {
	const now = new Date();
	const resetAt = new Date(now.getTime() + windowMs);
	const live = { $gt: ["$resetAt", now] };
	const doc = await RateLimitModel.findOneAndUpdate(
		{ key },
		[
			{
				$set: {
					count: { $cond: [live, { $add: ["$count", cost] }, cost] },
					resetAt: { $cond: [live, "$resetAt", resetAt] },
				},
			},
		],
		{
			...shortLivedWrite(),
			returnDocument: "after",
			updatePipeline: true,
			upsert: true,
		}
	).lean<{ count: number; resetAt: Date }>();
	return {
		count: doc?.count ?? cost,
		resetAt: (doc?.resetAt ?? resetAt).getTime(),
	};
}

/**
 * Takes `cost` hits off the window of `key` that ends at `resetAt`, and off no
 * later one. A failure here never changes the answer.
 */
export async function giveBackMongo(
	key: string,
	resetAt: number,
	cost: number
): Promise<void> {
	await RateLimitModel.updateOne(
		{ key, resetAt: new Date(resetAt) },
		{ $inc: { count: -cost } },
		shortLivedWrite()
	).catch(() => undefined);
}

/** Fixed-window rate limiter → 429 `{ error: { code: "RATE_LIMITED" } }`. */
export const rateLimit = (
	options: RateLimitOptions
): MiddlewareHandler<AppEnv> =>
	createMiddleware<AppEnv>(async (c, next) => {
		const cost = (await options.cost?.(c)) ?? 1;
		if (cost === 0) {
			await next();
			return;
		}
		const by = options.by ?? "user";
		let subject: string;
		if (typeof by === "function") {
			subject = by(c);
		} else if (by === "user" && c.get("user")) {
			subject = `u:${c.get("user")?.id}`;
		} else {
			// IPv6 is bucketed to its /64: one subscriber owns the whole /64
			// and could otherwise rotate addresses to dodge every limit.
			subject = `ip:${rateLimitSubjectIp(getClientIp(c), options.ipv6Prefix)}`;
		}
		const key = `${options.key}:${subject}`;
		const inMemory = options.store === "memory";
		const bucket = inMemory
			? memoryRateLimits.hit(key, options.windowMs, Date.now(), cost)
			: await hitMongo(key, options.windowMs, cost);
		const { count, resetAt } = bucket;
		const giveBack = async () => {
			if (inMemory) {
				bucket.count -= cost;
				return;
			}
			await giveBackMongo(key, resetAt, cost);
		};
		c.header("X-RateLimit-Limit", String(options.max));
		c.header("X-RateLimit-Remaining", String(Math.max(0, options.max - count)));
		if (count > options.max) {
			if (options.countRefused === false) {
				await giveBack();
			}
			c.header(
				"Retry-After",
				String(Math.max(1, Math.ceil((resetAt - Date.now()) / 1000)))
			);
			throw new HttpError(429, "RATE_LIMITED", "Too many requests");
		}
		await next();
		// Hono has turned what the route threw into the answer by now.
		if (options.countRefused === false && c.res.status >= 400) {
			await giveBack();
		}
	});

/**
 * Requests a minute one address may make to a public read. The website's
 * shared reads (`apiGetPublic`, @hype/contracts/public-reads) carry no visitor
 * address, so all of its visitors together count as one address here
 * (titantf/titan#1577): a number that fits one person blocks everybody.
 */
export const PUBLIC_READ_LIMIT = 1200;

/** The limiter of a route in PUBLIC_READS; `key` names its bucket. */
export const publicReadLimit = (key: string): MiddlewareHandler<AppEnv> =>
	rateLimit({
		by: "ip",
		key,
		max: PUBLIC_READ_LIMIT,
		store: "memory",
		windowMs: 60_000,
	});
