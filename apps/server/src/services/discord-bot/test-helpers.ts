// Shared setup of the Discord bot API tests (discord-bot.test.ts and
// discord-bot-privacy.test.ts): the real app on the test database, three
// seeded players, a caller that speaks the bot's protocol and a capture of the
// request log.
//
// The test file sets the environment first (DATABASE_URL, JOBS_ENABLED and
// DISCORD_BOT_API_TOKEN_SHA256 = TOKEN_HASHES), then calls bootBotApi(), which
// only then loads the app.
import { afterAll, beforeAll } from "bun:test";
import { createHash } from "node:crypto";

import { clearTestDatabase, resetTestDatabase } from "../../testing/db";
import type { LeaderboardRow, PlayerCard } from "./schemas";
import { DISCORD_USER_HEADER } from "./schemas";

export const sha256 = (s: string) =>
	createHash("sha256").update(s).digest("hex");
export const TOKEN = "discord-bot-test-token-0123456789abcdef";
export const OLD_TOKEN = "discord-bot-old-token-0123456789abcdef";
/** "new,old" as during a rotation, plus an entry that is not a hash. */
export const TOKEN_HASHES = `${sha256(TOKEN)}, ${sha256(OLD_TOKEN).toUpperCase()},nonsense`;

export const BASE = "/api/discord/bot";
/** Discord ids. Alpha, Bravo and Hidden are linked; nobody is not. */
export const ID = {
	alpha: "100000000000000001",
	bravo: "100000000000000002",
	hidden: "100000000000000003",
	nobody: "100000000000000099",
};
/** The one answer for everything the asker may not see. */
export const NOT_FOUND = { player: null, status: "not_found" };

export interface CallOptions {
	body?: unknown;
	cookie?: string;
	/** Sent as the X-Discord-User-Id header. */
	discordId?: string;
	method?: string;
	/** Sent as X-Request-Id, to find the call's entry in the request log. */
	requestId?: string;
	/** Bearer token. Default: the valid one. null = no Authorization header. */
	token?: string | null;
}

/** JSON body of any bot API answer; a test asserts the fields it expects. */
export interface BotApiBody {
	board?: string;
	error?: { code?: string };
	linked?: boolean;
	player?: PlayerCard | null;
	removed?: boolean;
	rows?: LeaderboardRow[];
	shared?: boolean;
	status?: string;
}

/** One entry of the request log (a wide event). */
export type LogEvent = Record<string, unknown> & {
	path?: string;
	requestId?: string;
};

interface SeedOptions {
	discordId?: string;
	privateProfile?: boolean;
	/** Left out = the row has no sharing field, as a fresh website link. */
	shareRank?: boolean;
}

const settle = () => new Promise((r) => setTimeout(r, 20));

export async function bootBotApi() {
	const { mongoose, AccountModel, ProfileModel, UserModel } = await import(
		"@hype/db"
	);
	const { initLogger } = await import("evlog");
	const { createApp } = await import("../../app");
	const { auth } = await import("../../services");

	const app = createApp();
	const events: LogEvent[] = [];
	// Capture every wide event, after the app set its own logger up. Redaction
	// is off on purpose: an id that reached the log must show up here as it
	// is, not masked.
	initLogger({
		drain: (ctx) => {
			events.push(ctx.event as LogEvent);
		},
		env: { service: "hype-server" },
		redact: false,
		silent: true,
	});

	async function call(path: string, opts: CallOptions = {}) {
		const token = opts.token === undefined ? TOKEN : opts.token;
		const res = await app.request(`${BASE}${path}`, {
			...(opts.body === undefined ? {} : { body: JSON.stringify(opts.body) }),
			headers: {
				...(token === null ? {} : { authorization: `Bearer ${token}` }),
				...(opts.cookie ? { cookie: opts.cookie } : {}),
				...(opts.discordId === undefined
					? {}
					: { [DISCORD_USER_HEADER]: opts.discordId }),
				...(opts.body === undefined
					? {}
					: { "content-type": "application/json" }),
				...(opts.requestId ? { "x-request-id": opts.requestId } : {}),
			},
			method: opts.method ?? "GET",
		});
		return { body: (await res.json()) as BotApiBody, status: res.status };
	}

	/** The request log entry of the call sent with this X-Request-Id. */
	async function eventFor(requestId: string): Promise<LogEvent> {
		for (let i = 0; i < 50; i += 1) {
			const found = events.find((e) => e.requestId === requestId);
			if (found) {
				return found;
			}
			// biome-ignore lint/performance/noAwaitInLoops: polling for the drain
			await settle();
		}
		throw new Error(`no wide event for ${requestId}`);
	}

	/** The `account` row of a Discord link, or null. */
	const discordLink = (discordId: string) =>
		AccountModel.findOne({
			accountId: discordId,
			providerId: "discord",
		}).lean();

	/** A link row as the website's Discord OAuth writes it: no sharing field. */
	const linkDiscord = (discordId: string, userId: string) =>
		AccountModel.create({
			accountId: discordId,
			providerId: "discord",
			userId,
		});

	let seq = 0;
	const steamIds = { Alpha: "", Bravo: "", Hidden: "" };
	/** Website user ids of the seeded players. */
	const userIds = { Alpha: "", Bravo: "", Hidden: "" };

	async function player(
		name: keyof typeof userIds,
		score: number,
		extra: SeedOptions = {}
	) {
		seq += 1;
		const steamId = String(76_561_198_300_000_000n + BigInt(seq));
		steamIds[name] = steamId;
		const ctx = await auth.$context;
		const user = await ctx.internalAdapter.createUser(
			{
				email: `${steamId}@steam.invalid`,
				emailVerified: false,
				name,
				role: "user",
			},
			{ method: "admin" }
		);
		userIds[name] = user.id;
		await UserModel.updateOne({ _id: user.id }, { $set: { steamId } });
		await ProfileModel.create({
			country: "SG",
			name,
			score,
			settings: { privateProfile: extra.privateProfile ?? false },
			stats: { deaths: 10, kills: 25 },
			steamId,
			userId: user.id,
		});
		if (extra.discordId) {
			await linkDiscord(extra.discordId, user.id);
			if (extra.shareRank !== undefined) {
				await AccountModel.updateOne(
					{ accountId: extra.discordId, providerId: "discord" },
					{ $set: { shareRank: extra.shareRank } }
				);
			}
		}
		// Every player also has the Steam account row the website creates.
		await AccountModel.create({
			accountId: steamId,
			providerId: "steam",
			userId: user.id,
		});
	}

	beforeAll(async () => {
		await resetTestDatabase();
		// Alpha is linked and never touched sharing. Bravo shares. Hidden
		// shares too, but the profile is private.
		await player("Alpha", 9000, { discordId: ID.alpha });
		await player("Bravo", 5000, { discordId: ID.bravo, shareRank: true });
		await player("Hidden", 7000, {
			discordId: ID.hidden,
			privateProfile: true,
			shareRank: true,
		});
	});

	afterAll(async () => {
		await mongoose.connection.asPromise();
		await clearTestDatabase();
		await mongoose.disconnect();
	}, 60_000);

	return {
		AccountModel,
		call,
		discordLink,
		eventFor,
		linkDiscord,
		steamIds,
		userIds,
	};
}
