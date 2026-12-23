/**
 * One-off (#1552): copy the profile guestbook entries into the posts, with the
 * same ids, authors and dates. See services/social/guestbook-to-posts.
 *   bun src/scripts/guestbook-to-posts.ts                      dry run: counts only
 *   bun src/scripts/guestbook-to-posts.ts --apply              copy
 *   bun src/scripts/guestbook-to-posts.ts --since=<ISO> [--apply]
 *     catch-up after the site switched; <ISO> is `startedAt` of the last copy
 * The old collection is only read. Safe to run again: a second run finds
 * nothing left to do. Prints counts only, never text or players.
 */
import { createDb, mongoose } from "@hype/db";
import { describeMongoUrl } from "@hype/db/lib/mongo-url";

import { ENV } from "../env.server";
import type { MovePass } from "../services/social/comments-to-posts";
import {
	compareGuestbook,
	moveGuestbook,
} from "../services/social/guestbook-to-posts";

const apply = process.argv.includes("--apply");
const since = process.argv
	.find((arg) => arg.startsWith("--since="))
	?.slice("--since=".length);
const sinceDate = since === undefined ? null : new Date(since);
if (sinceDate && Number.isNaN(sinceDate.getTime())) {
	throw new Error(`--since is not a date: ${since}`);
}
const pass: MovePass = sinceDate
	? { mode: "catch-up", since: sinceDate }
	: { mode: "copy" };

console.log(
	`guestbook-to-posts: ${pass.mode}, ${apply ? "APPLY" : "dry run"}, target ${describeMongoUrl(ENV.DATABASE_URL)}`
);
await createDb(ENV, {
	appName: "hype-guestbook-to-posts",
	// a one-off: never create a missing model collection on the target
	autoCreate: false,
	autoIndex: false,
});
const startedAt = new Date().toISOString();
const before = await compareGuestbook();
const moved = await moveGuestbook(pass, apply);
const after = await compareGuestbook();
const left = apply ? await moveGuestbook(pass, false) : null;
await mongoose.disconnect();

console.log(
	JSON.stringify(
		{ after, before, mode: pass.mode, moved, startedAt, stillToMove: left },
		null,
		2
	)
);
