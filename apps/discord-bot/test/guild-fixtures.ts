// Shared fakes for test/guild-logs.test.ts and test/starboard.test.ts.
import type { DiscordCall, DiscordSend } from "../src/discord-queue";

export const GUILD = "100000000000000001";
export const BOT = "100000000000000002";
export const USER = "100000000000000003";
export const MOD = "100000000000000004";
export const CHAT = "100000000000000010";
export const MEMBERS = "100000000000000011";
export const MESSAGES = "100000000000000012";
export const MODERATION = "100000000000000013";
export const STARS = "100000000000000014";
export const HONEYPOT = "100000000000000015";
export const SECRET_TEXT = "my secret words";
const CHANNEL = /^\/channels\/\d+$/;

/** An answer about who sees what: everybody sees every channel of the server. */
export function openServer(
	call: DiscordCall
): { json: object; status: number } | null {
	if (call.path === `/guilds/${GUILD}`) {
		return {
			json: { roles: [{ id: GUILD, permissions: "1024" }] },
			status: 200,
		};
	}
	return call.method === "GET" && CHANNEL.test(call.path)
		? { json: { permission_overwrites: [], type: 0 }, status: 200 }
		: null;
}

/** A fake Discord: records calls and answers with `answer`. */
export function fakeDiscord(
	answer: (call: DiscordCall) => { json?: unknown; status: number } = () => ({
		json: { id: "100000000000000099" },
		status: 200,
	})
) {
	const calls: DiscordCall[] = [];
	const send: DiscordSend = (call) => {
		calls.push(call);
		const { json = null, status } = answer(call);
		return Promise.resolve({ json, status });
	};
	const posts = () =>
		calls.filter((c) => c.method === "POST" && c.path.endsWith("/messages"));
	return { calls, posts, send };
}

export const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

export const embedOf = (call: DiscordCall | undefined) =>
	(call?.body as { embeds?: Record<string, unknown>[] } | undefined)
		?.embeds?.[0] ?? {};
