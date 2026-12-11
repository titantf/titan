// Discord announcement of a newly published blog post or patch note (legacy
// blog.php / patch.php posted "<@&role> https://titan.tf/blog/<id>" to the
// announcements webhook). Sent once per document: the first publish claims
// `announcedAt`, so later edits never repost; a failed post releases the
// claim so the next publish (edit to visible) tries again.
import type { mongoose } from "@hype/db";
import { BlogPostModel, PatchModel } from "@hype/db";

import { ENV } from "../../env.server";
import { absoluteSiteUrl } from "../../lib/site";
import { postJsonWebhook } from "../../lib/webhook";

export type AnnounceKind = "blog" | "patch";

/** Message + allowed mentions (only the configured role may be pinged). */
export function announcementBody(url: string, roleId?: string | null) {
	return roleId
		? {
				allowed_mentions: { parse: [], roles: [roleId] },
				content: `<@&${roleId}> ${url}`,
			}
		: { allowed_mentions: { parse: [] }, content: url };
}

/**
 * Announce `id` when it is visible and not yet announced. Call after the
 * publishing transaction committed. Never throws.
 */
export async function announcePublished(
	kind: AnnounceKind,
	id: mongoose.Types.ObjectId | string
): Promise<boolean> {
	const webhook = ENV.DISCORD_ANNOUNCEMENTS_WEBHOOK_URL;
	if (!webhook?.startsWith("https://")) {
		return false;
	}
	const model = (kind === "blog"
		? BlogPostModel
		: PatchModel) as unknown as typeof BlogPostModel;
	const now = new Date();
	const claimed = await model
		.findOneAndUpdate(
			{ _id: id, announcedAt: { $exists: false }, visible: true },
			{ $set: { announcedAt: now } },
			{ projection: { _id: 1, number: 1 } }
		)
		.lean<{ _id: mongoose.Types.ObjectId; number?: string }>();
	if (!claimed) {
		return false;
	}
	const path =
		kind === "blog"
			? `/blog/${String(claimed._id)}`
			: `/patches/${encodeURIComponent(claimed.number ?? "")}`;
	const ok = await postJsonWebhook(
		`social.announce.${kind}`,
		webhook,
		announcementBody(absoluteSiteUrl(path), ENV.DISCORD_ANNOUNCEMENTS_ROLE_ID),
		{ timeoutMs: 5000 }
	);
	if (!ok) {
		await model.updateOne(
			{ _id: claimed._id, announcedAt: now },
			{ $unset: { announcedAt: 1 } }
		);
	}
	return ok;
}

const DISCORD_MARKDOWN = /[\\*_~|>#[\]()`<]/gu;
const URL_SCHEME = /(?<scheme>[a-z][a-z0-9+.-]*):(?=\/\/)/giu;
const LINE_BREAKS = /\s*[\r\n]+\s*/gu;
const TRAILING_BACKSLASHES = /\\+$/u;

/**
 * User text for a Discord message: one line (no headers, quotes or lists),
 * every Markdown character escaped (no bold, masked links, code, spoilers,
 * custom emoji or timestamps) and links defanged (a zero-width space after
 * `scheme:`)
 * so nothing renders as a clickable link under the site webhook's name.
 */
export function escapeDiscordText(text: string): string {
	return text
		.replace(LINE_BREAKS, " ")
		.trim()
		.replace(URL_SCHEME, "$1:\u200b")
		.replace(DISCORD_MARKDOWN, (ch) => `\\${ch}`);
}

/** Escaped user text cut to `max` characters without leaving a dangling escape. */
export function truncateEscaped(escaped: string, max: number): string {
	if (escaped.length <= max) {
		return escaped;
	}
	const cut = escaped.slice(0, max - 1);
	const trailing = cut.length - cut.replace(TRAILING_BACKSLASHES, "").length;
	return `${trailing % 2 === 1 ? cut.slice(0, -1) : cut}…`;
}

/** Discord message flag: do not unfurl links into embeds. */
const SUPPRESS_EMBEDS = 4;

/**
 * Relay a new activity post / reply to Discord (legacy add_post.php and
 * post_comment.php). Mentions disabled, 1900 characters max. Fire-and-forget.
 * User-written parts must go through `escapeDiscordText`; `suppressEmbeds`
 * keeps links in them from unfurling.
 */
export function relayActivity(
	content: string,
	{ suppressEmbeds = false }: { suppressEmbeds?: boolean } = {}
): Promise<boolean> {
	const url = ENV.DISCORD_ACTIVITY_WEBHOOK_URL;
	if (!url?.startsWith("https://")) {
		return Promise.resolve(false);
	}
	return postJsonWebhook(
		"social.activity.discord",
		url,
		{
			allowed_mentions: { parse: [] },
			content: content.slice(0, 1900),
			...(suppressEmbeds ? { flags: SUPPRESS_EMBEDS } : {}),
		},
		{ timeoutMs: 5000 }
	);
}
