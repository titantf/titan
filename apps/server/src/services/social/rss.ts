// RSS 2.0 feeds (rss_activity.php, rss_blogs.php, rss_patches.php).
// The self link uses the configured public origin, never the Host header.
import { BlogPostModel, DELETED, PatchModel, PostModel } from "@hype/db";
import { escapeHtml, excerpt } from "../../lib/sanitize";
import { loadAuthors } from "./authors";
import { PUBLISHED } from "./content-common";
import { contentExcerpt, loadContentRenderContext } from "./content-text";

/** Legacy feeds return the 5 latest items. */
export const RSS_LIMIT = 5;

interface RssItem {
	description: string;
	link: string;
	pubDate: Date;
	title: string;
}

export function renderRss(opts: {
	description: string;
	items: RssItem[];
	link: string;
	selfUrl: string;
	title: string;
}): string {
	const e = escapeHtml;
	const items = opts.items
		.map(
			(i) => `
	<item>
		<title>${e(i.title)}</title>
		<link>${e(i.link)}</link>
		<guid>${e(i.link)}</guid>
		<pubDate>${i.pubDate.toUTCString()}</pubDate>
		<description>${e(i.description)}</description>
	</item>`
		)
		.join("");
	return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
	<title>${e(opts.title)}</title>
	<link>${e(opts.link)}</link>
	<description>${e(opts.description)}</description>
	<atom:link href="${e(opts.selfUrl)}" rel="self" type="application/rss+xml" />${items}
</channel>
</rss>
`;
}

/** rss_activity: latest 5 visible user posts. */
export async function activityRss(origin: string) {
	const posts = await PostModel.find({ deleted: DELETED.visible, kind: "user" })
		.sort("-createdAt -_id")
		.limit(RSS_LIMIT)
		.select("authorId message createdAt legacyId legacyTextFixedAt")
		.lean();
	const [authors, context] = await Promise.all([
		loadAuthors(posts.map((p) => p.authorId)),
		loadContentRenderContext(posts),
	]);
	return renderRss({
		description: "Latest posts from the activity feed.",
		items: posts.map((p) => ({
			description: contentExcerpt(p, 500, context),
			link: `${origin}/activity/${p._id}`,
			pubDate: p.createdAt,
			title: authors.get(String(p.authorId))?.name ?? "Post",
		})),
		link: `${origin}/activity`,
		selfUrl: `${origin}/api/social/rss/activity`,
		title: "Activity",
	});
}

/** rss_blogs: latest 5 visible blog posts. */
export async function blogsRss(origin: string) {
	const blogs = await BlogPostModel.find(PUBLISHED)
		.sort("-publishedAt")
		.limit(RSS_LIMIT)
		.select("title content publishedAt")
		.lean();
	return renderRss({
		description: "News and articles.",
		items: blogs.map((b) => ({
			description: excerpt(b.content ?? "", 500),
			link: `${origin}/blog/${b._id}`,
			pubDate: b.publishedAt,
			title: b.title ?? "",
		})),
		link: `${origin}/blog`,
		selfUrl: `${origin}/api/social/rss/blogs`,
		title: "Blog",
	});
}

/** rss_patches: latest 5 visible patches; title "Patch <n> (<title>)". */
export async function patchesRss(origin: string) {
	const patches = await PatchModel.find(PUBLISHED)
		.sort("-publishedAt")
		.limit(RSS_LIMIT)
		.select("number title content publishedAt")
		.lean();
	return renderRss({
		description: "Patch notes.",
		items: patches.map((p) => ({
			description: excerpt(p.content ?? "", 500),
			link: `${origin}/patches/${encodeURIComponent(p.number)}`,
			pubDate: p.publishedAt,
			title: `Patch ${p.number}${p.title ? ` (${p.title})` : ""}`,
		})),
		link: `${origin}/patches`,
		selfUrl: `${origin}/api/social/rss/patches`,
		title: "Patch notes",
	});
}
