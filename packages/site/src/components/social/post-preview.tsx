// A post in short form, for a card that leads to it: the post a reply answers
// (a profile's Replies tab, #965) and the post a quote is about (#789).
import { cn } from "@hype/ui/lib/utils";
import { Prose } from "@/components/site/prose";
import { uploadSrc } from "@/lib/art-src";
import { HeadlineText } from "./headline-text";
import type { FeedPost } from "./types";

const IMG_RE = /<img\b[^>]*>/gi;
const SRC_RE = /\bsrc="([^"]+)"/i;
const EMOTE_RE = /\bclass="[^"]*\bemote\b/i;

/** The post's first picture for the thumbnail: an attachment, the news picture or one in its text. */
export function thumbOf(post: FeedPost): string | null {
	const attached = post.attachments?.[0];
	if (attached) {
		return attached.thumbUrl ?? attached.url;
	}
	if (post.news?.picture) {
		return post.news.picture;
	}
	for (const tag of post.html.match(IMG_RE) ?? []) {
		const src = SRC_RE.exec(tag)?.[1];
		if (src && !EMOTE_RE.test(tag)) {
			return src.replaceAll("&amp;", "&");
		}
	}
	return null;
}

/** The post's first picture, small and square; nothing without one. */
export function PreviewThumb({ post }: { post: FeedPost }) {
	const thumb = thumbOf(post);
	return thumb ? (
		// biome-ignore lint/performance/noImgElement: a small thumbnail of a picture the post already shows
		<img
			alt=""
			className="size-16 shrink-0 rounded-lg bg-muted object-cover"
			decoding="async"
			height={64}
			loading="lazy"
			src={uploadSrc(thumb) ?? thumb}
			width={64}
		/>
	) : null;
}

/** The post's words, cut to three lines (pictures go to the thumbnail). */
export function PreviewText({
	className,
	post,
}: {
	className?: string;
	post: FeedPost;
}) {
	if (post.news) {
		return (
			<p className={cn("line-clamp-3 text-sm", className)}>
				<span className="font-medium">{post.news.title}</span>
				{post.news.excerpt ? ` ${post.news.excerpt}` : null}
			</p>
		);
	}
	if (post.event && !post.html) {
		return (
			<p
				className={cn("line-clamp-3 text-muted-foreground text-sm", className)}
			>
				<HeadlineText kind={post.kind}>{post.event.subtitle}</HeadlineText>
			</p>
		);
	}
	return (
		<Prose
			className={cn(
				"line-clamp-3 [&_.embed]:hidden [&_iframe]:hidden [&_img:not(.emote)]:hidden",
				className
			)}
			html={post.html}
		/>
	);
}
