import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import { optionalPart } from "@/lib/optional-part";
import { GuestbookLine } from "./guestbook-line";
import { HighlightedLine, isHighlighted } from "./highlight-mark";
import { HomePinnedLine } from "./home-pin";
import { RepostLine } from "./repost-line";
import type { FeedPost } from "./types";

/* Only a guild post gets the guild's line (#741). */
const GuildPostStrip = dynamic(
	() =>
		optionalPart(import("./guild-post-strip").then((m) => m.GuildPostStrip)),
	{ loading: () => <div aria-hidden="true" className="-mb-2 h-9" /> }
);

/**
 * The lines over a card: "Pinned" for a staff pin, "Highlighted" for a paid
 * highlight (#345), then the list's own strip.
 * On the post's own page and in its dialog no list brings one, so a post
 * pinned in its guild gets the guild's line here (#1575). A guestbook post
 * says whose guestbook it is in (#1552), but not in that guestbook. A reposted
 * post says who reposted it (#789).
 */
export function CardLines({
	inGuestbook,
	onPage,
	post,
	strip,
}: {
	inGuestbook: boolean;
	onPage: boolean;
	post: FeedPost;
	strip: ReactNode;
}) {
	const visible = post.deleted === 0;
	return (
		<>
			{visible && post.homePinned ? <HomePinnedLine /> : null}
			{isHighlighted(post) ? <HighlightedLine /> : null}
			{visible && post.repost ? (
				<RepostLine post={post} repost={post.repost} />
			) : null}
			{strip}
			{visible && onPage && post.guild?.pinned ? (
				<GuildPostStrip post={post} />
			) : null}
			{visible && post.guestbook && !inGuestbook ? (
				<GuestbookLine guestbook={post.guestbook} />
			) : null}
		</>
	);
}
