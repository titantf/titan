// Client of the bot's backend API (apps/server/src/routes/discord.ts,
// /api/discord/bot/*). The bot has no database access: everything it shows
// comes from here. Every answer is parsed, so a changed or broken backend
// becomes one clean error instead of a half-filled Discord message.
import { z } from "zod";

import { type Call, type GameBackend, gameBackend } from "./backend-game";
import { playerSchema } from "./backend-player";
import type { Board } from "./definitions";
import { type TicketBackend, ticketBackend } from "./tickets/backend";

const rowSchema = z.object({
	countryCode: z.string().nullable(),
	kdr: z.number().optional(),
	level: z.number().optional(),
	name: z.string(),
	players: z.number().optional(),
	rank: z.number(),
	/** Rebirths so far; no name shows them (#1916). Absent without one. */
	rebirths: z.number().optional(),
	score: z.number().optional(),
	skillRating: z.number().optional(),
	topSpeed: z.number().optional(),
});
export type LeaderboardRow = z.infer<typeof rowSchema>;

const leaderboardSchema = z.object({ rows: z.array(rowSchema).max(50) });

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

export interface Backend extends GameBackend, TicketBackend {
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
	/**
	 * Remove the link of a Discord account. True when one existed. A banned
	 * player keeps the link: the backend answers 403.
	 */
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

type Method = Parameters<Call>[0];
/** A JSON body, and the Discord id sent as DISCORD_USER_HEADER. */
type CallOptions = NonNullable<Parameters<Call>[3]>;

function requestInit(
	method: Method,
	{ body, discordId, idempotencyKey }: CallOptions,
	options: Pick<HttpBackendOptions, "timeoutMs" | "token">
): RequestInit {
	const headers: Record<string, string> = {
		Accept: "application/json",
		Authorization: `Bearer ${options.token}`,
	};
	if (discordId !== undefined) {
		headers[DISCORD_USER_HEADER] = discordId;
	}
	if (idempotencyKey !== undefined) {
		// The same key on every try: the backend runs the write once.
		headers["Idempotency-Key"] = idempotencyKey;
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

	const call: Call = async (method, path, schema, about = {}) => {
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
	};

	return {
		...gameBackend(call),
		...ticketBackend(call),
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
