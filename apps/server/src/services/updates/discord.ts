// The Discord post of an update staff ticked Discord for (#1962), when its
// date comes. The feed takes an update once, by its key (post.ts), and
// `discordAt` is noted after that: a run cut off in between, or a database
// error, leaves the update to the next run, and it still goes out once. A later
// edit never posts it again. What Discord cannot take now waits in the feed's
// own queue.
import { updatePath } from "@hype/contracts/updates-limits";
import { UpdateEntryModel } from "@hype/db";

import { ENV } from "../../env.server";
import { type PostDeps, postToFeed, targetOf } from "../discord-feeds/post";
import { discordText } from "../discord-feeds/text";
import { announcementBody } from "../social/announce";

/** An update that went out, or was edited, longer ago than this stays quiet. */
export const DISCORD_CATCHUP_MS = 24 * 60 * 60_000;

/** Updates that Discord still has to get, now or later. */
export function unpostedUpdates(now: Date) {
	const since = new Date(now.getTime() - DISCORD_CATCHUP_MS);
	return {
		$or: [{ date: { $gt: since } }, { updatedAt: { $gt: since } }],
		discordAt: null,
		hidden: { $ne: true },
		"shows.discord": true,
	};
}

interface Due {
	cover?: { url?: string | null } | null;
	slug: string;
	summary: string;
	title: string;
}

/** Post what is due. Returns how many went out, or will. */
export async function postUpdates(
	now = new Date(),
	deps: PostDeps = {}
): Promise<number> {
	if (!targetOf("announcements", deps)) {
		return 0;
	}
	const due = { ...unpostedUpdates(now), date: { $lte: now } };
	const rows = await UpdateEntryModel.find(due)
		.sort({ date: 1, _id: 1 })
		.select("_id")
		.lean();
	let posted = 0;
	for (const { _id } of rows) {
		// biome-ignore lint/performance/noAwaitInLoops: one post at a time, in order
		const update = await UpdateEntryModel.findOne({ ...due, _id })
			.select("cover slug summary title")
			.lean<Due>();
		// Hidden, or posted by another run, since the list was read.
		if (!update) {
			continue;
		}
		const { summary, title } = update;
		const result = await postToFeed(
			"announcements",
			`update:${String(_id)}`,
			announcementBody(
				{
					author: "Update",
					description:
						summary === title ? undefined : discordText(summary, 600),
					image: update.cover?.url,
					title: discordText(title, 256),
					url: updatePath(update.slug),
				},
				ENV.DISCORD_ANNOUNCEMENTS_ROLE_ID
			),
			{},
			deps
		);
		// Also after a refused post: the same text would be refused again.
		await UpdateEntryModel.updateOne(
			{ _id, discordAt: null },
			{ $set: { discordAt: now } },
			{ timestamps: false }
		);
		if (result !== "failed" && result !== "duplicate") {
			posted += 1;
		}
	}
	return posted;
}
