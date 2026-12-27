// Who made a post and when, for its card: a player, a news bot or the site.
import { plainPlayerName } from "@hype/contracts/colour-codes";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import { PlayerLink } from "@/components/social/profile-hover";
import { TAP_LINE_DOWN } from "@/lib/tap-area";
import { AuthorAvatar, AuthorLine } from "./author";
import { EditedLabel } from "./edit-history";
import { HeadlineText } from "./headline-text";
import { BotAvatarLink, BotLine } from "./news/bot-mark";
import { postHref } from "./post-href";
import { SystemIcon } from "./system-icon";
import { TimeAgo } from "./time-ago";
import type { FeedPost } from "./types";

export function PostAvatar({ post }: { post: FeedPost }) {
	const { event, author } = post;
	if (post.news) {
		return <BotAvatarLink bot={post.news.bot} />;
	}
	// System events without a person (or announcements) show an icon.
	if (event && !(author && event.icon !== "newspaper")) {
		return (
			<div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand/15">
				<SystemIcon className="size-5 text-brand-text" name={event.icon} />
			</div>
		);
	}
	if (!author) {
		return null;
	}
	return (
		<PlayerLink
			aria-label={plainPlayerName(author.name)}
			steamId={author.steamId}
		>
			<AuthorAvatar author={author} size="lg" />
		</PlayerLink>
	);
}

export function PostHeading({ post }: { post: FeedPost }) {
	const { event, author } = post;
	if (post.news) {
		return <BotLine bot={post.news.bot} />;
	}
	if (event) {
		return (
			<Link
				className="block font-bold text-[15px] leading-5 hover:underline"
				href={event.href as Route}
				prefetch={false}
			>
				<HeadlineText kind={post.kind}>{event.title}</HeadlineText>
			</Link>
		);
	}
	return author ? <AuthorLine author={author} stacked /> : null;
}

/** When the post was made, linking to it, and whether it was edited. */
export function PostWhen({ post }: { post: FeedPost }) {
	return (
		<>
			<Link
				className={cn("hover:underline", TAP_LINE_DOWN)}
				href={postHref(post.id)}
			>
				<TimeAgo date={post.createdAt} />
			</Link>
			{post.editedAt && post.deleted === 0 ? (
				<span>
					· <EditedLabel date={post.editedAt} id={post.id} type="post" />
				</span>
			) : null}
		</>
	);
}
