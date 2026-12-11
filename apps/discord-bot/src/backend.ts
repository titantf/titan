// Client of the bot's backend API (apps/server/src/routes/discord.ts,
// /api/discord/bot/*). The bot has no database access: everything it shows
// comes from here. Every answer is parsed, so a changed or broken backend
// becomes one clean error instead of a half-filled Discord message.
import { z } from "zod";

import type { Board } from "./definitions";

const rowSchema = z.object({
	countryCode: z.string().nullable(),
	kdr: z.number().optional(),
	level: z.number().optional(),
	name: z.string(),
	players: z.number().optional(),
	rank: z.number(),
	score: z.number().optional(),
	skillRating: z.number().optional(),
	topSpeed: z.number().optional(),
});
export type LeaderboardRow = z.infer<typeof rowSchema>;

const leaderboardSchema = z.object({ rows: z.array(rowSchema).max(50) });

const playerSchema = z.object({
	avatar: z.string().nullable(),
	country: z.object({ code: z.string(), name: z.string() }).nullable(),
	deaths: z.number(),
	kdr: z.number(),
	kills: z.number(),
	level: z.number(),
	name: z.string(),
	private: z.boolean(),
	rank: z.object({
		country: z.number().nullable(),
		overall: z.number(),
		total: z.number(),
	}),
	score: z.number(),
	steamId: z.string().regex(/^\d{17}$/u),
});
export type PlayerCard = z.infer<typeof playerSchema>;

// "not_found" also covers what the asker may not see: a private profile, and
// a linked member who did not turn sharing on. The backend gives one answer
// for all of them, so the bot cannot leak which one it was.
const lookupSchema = z.discriminatedUnion("status", [
	z.object({ player: playerSchema, status: z.literal("ok") }),
	z.object({ status: z.literal("not_found") }),
]);
export type PlayerLookup = z.infer<typeof lookupSchema>;

const removedSchema = z.object({ removed: z.boolean() });

const sharingSchema = z.object({ linked: z.boolean(), shared: z.boolean() });
/** Whether a Discord account is linked, and whether its owner lets others see the rank. */
export type Sharing = z.infer<typeof sharingSchema>;

export interface Backend {
	leaderboard: (board: Board) => Promise<LeaderboardRow[]>;
	/**
	 * The player linked to a Discord account; `self` = the owner is asking.
	 * Anyone else gets the player only when the owner turned sharing on.
	 */
	linked: (discordId: string, self: boolean) => Promise<PlayerLookup>;
	/** A player by handle, SteamID or exact Steam name. */
	player: (query: string) => Promise<PlayerLookup>;
	/** Turn sharing on or off for the owner of a Discord account. */
	setSharing: (discordId: string, shared: boolean) => Promise<Sharing>;
	/** The sharing setting of a Discord account. */
	sharing: (discordId: string) => Promise<Sharing>;
	/** Remove the link of a Discord account. True when one existed. */
	unlink: (discordId: string) => Promise<boolean>;
}

export class BackendError extends Error {
	readonly status: number | null;
	constructor(message: string, status: number | null = null) {
		super(message);
		this.name = "BackendError";
		this.status = status;
	}
}

export interface HttpBackendOptions {
	baseUrl: string;
	fetch?: typeof fetch;
	/** Leaderboards are kept this long in the bot (the server caches 5 minutes itself). */
	leaderboardTtlMs?: number;
	now?: () => number;
	timeoutMs: number;
	token: string;
}

const MAX_BODY_BYTES = 64 * 1024;
/**
 * The Discord account a call is about travels in this header, never in the
 * URL: request logs and proxy access logs record paths, not this header.
 */
export const DISCORD_USER_HEADER = "X-Discord-User-Id";

type Method = "GET" | "PUT" | "DELETE";

interface CallOptions {
	/** JSON body (PUT). */
	body?: unknown;
	/** Sent as DISCORD_USER_HEADER. */
	discordId?: string;
}

function requestInit(
	method: Method,
	{ body, discordId }: CallOptions,
	options: Pick<HttpBackendOptions, "timeoutMs" | "token">
): RequestInit {
	const headers: Record<string, string> = {
		Accept: "application/json",
		Authorization: `Bearer ${options.token}`,
	};
	if (discordId !== undefined) {
		headers[DISCORD_USER_HEADER] = discordId;
	}
	const init: RequestInit = {
		headers,
		method,
		// Never follow a redirect: the token must not travel to another host.
		redirect: "error",
		signal: AbortSignal.timeout(options.timeoutMs),
	};
	if (body !== undefined) {
		headers["Content-Type"] = "application/json";
		init.body = JSON.stringify(body);
	}
	return init;
}

/** The answer's JSON, checked against `schema`. Errors carry the status only. */
async function readAnswer<T>(res: Response, schema: z.ZodType<T>): Promise<T> {
	if (!res.ok) {
		throw new BackendError(`backend answered ${res.status}`, res.status);
	}
	const text = await res.text();
	if (text.length > MAX_BODY_BYTES) {
		throw new BackendError("backend answer too large", res.status);
	}
	let json: unknown;
	try {
		json = JSON.parse(text);
	} catch {
		// biome-ignore lint/style/useErrorCause: a parse error can quote the body; only the status travels
		throw new BackendError("backend answer is not JSON", res.status);
	}
	const parsed = schema.safeParse(json);
	if (!parsed.success) {
		throw new BackendError("backend answer has an unknown shape", res.status);
	}
	return parsed.data;
}

export function httpBackend(options: HttpBackendOptions): Backend {
	const doFetch = options.fetch ?? fetch;
	const now = options.now ?? Date.now;
	const ttl = options.leaderboardTtlMs ?? 60_000;
	const boards = new Map<Board, { at: number; rows: LeaderboardRow[] }>();

	async function call<T>(
		method: Method,
		path: string,
		schema: z.ZodType<T>,
		about: CallOptions = {}
	): Promise<T> {
		let res: Response;
		try {
			res = await doFetch(
				`${options.baseUrl}/api/discord/bot${path}`,
				requestInit(method, about, options)
			);
		} catch (error) {
			// The message never includes the URL's query (a player name), the Discord id or the token.
			const name = error instanceof Error ? error.name : "Error";
			// biome-ignore lint/style/useErrorCause: the cause is dropped on purpose, a fetch error can carry the bearer token
			throw new BackendError(
				name === "TimeoutError" ? "backend timed out" : "backend unreachable"
			);
		}
		return readAnswer(res, schema);
	}

	return {
		async leaderboard(board) {
			const hit = boards.get(board);
			if (hit && now() - hit.at < ttl) {
				return hit.rows;
			}
			const { rows } = await call(
				"GET",
				`/leaderboards/${board}`,
				leaderboardSchema
			);
			boards.set(board, { at: now(), rows });
			return rows;
		},
		linked: (discordId, self) =>
			call("GET", `/link?self=${self ? "true" : "false"}`, lookupSchema, {
				discordId,
			}),
		player: (query) =>
			call("GET", `/players?q=${encodeURIComponent(query)}`, lookupSchema),
		setSharing: (discordId, shared) =>
			call("PUT", "/link/sharing", sharingSchema, {
				body: { shared },
				discordId,
			}),
		sharing: (discordId) =>
			call("GET", "/link/sharing", sharingSchema, { discordId }),
		async unlink(discordId) {
			const { removed } = await call("DELETE", "/link", removedSchema, {
				discordId,
			});
			return removed;
		},
	};
}
