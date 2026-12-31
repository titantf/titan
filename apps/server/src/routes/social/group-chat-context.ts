// What the two files of guild and group chat routes share (#1964).
import { groupChatRefSchema } from "@hype/contracts/group-chats";
import { mongoose } from "@hype/db";
import { z } from "zod";

import { type AppContext, currentUser, tooManyRequests } from "../../lib/http";
import { hitMongo } from "../../lib/rate-limit";

export const chatParam = z.object({ chat: groupChatRefSchema });

export const viewerId = (c: AppContext) =>
	new mongoose.Types.ObjectId(currentUser(c).id);

/** The answer of a write that has nothing else to say. */
export const DONE = { ok: true } as const;

export const CHAT_NOT_FOUND = { code: "CHAT_NOT_FOUND", status: 404 } as const;
export const GUILD_CHAT = { code: "GUILD_CHAT", status: 400 } as const;
export const NOT_ALLOWED = { code: "NOT_ALLOWED", status: 403 } as const;
export const SILENCED = { code: "SILENCED", status: 403 } as const;

const HOUR_MS = 60 * 60 * 1000;

/** Counts `times` uses of an hourly limit and refuses past `max`. */
export async function countHourly(
	key: string,
	times: number,
	max: number,
	message: string
): Promise<void> {
	for (let used = 0; used < times; used += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: each counts on the same row
		const { count, resetAt } = await hitMongo(key, HOUR_MS);
		if (count > max) {
			throw tooManyRequests(message, resetAt);
		}
	}
}
