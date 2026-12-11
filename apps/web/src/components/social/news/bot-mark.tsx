"use client";

import { cn } from "@hype/ui/lib/utils";
import { RssIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { useNewsLinks } from "./news-links";
import { storedPicture } from "./news-logic";
import type { NewsBotSummary } from "./types";

const SIZES = {
	lg: "size-16 rounded-2xl [&>svg]:size-7",
	md: "size-10 rounded-[10px] [&>svg]:size-5",
	sm: "size-5 rounded-[5px] [&>svg]:size-3",
} as const;

/**
 * A bot's picture. Square with soft corners where players are round, so a
 * bot is told apart by shape too. Without a picture: the feed mark on paper.
 */
export function BotAvatar({
	bot,
	size = "md",
	className,
}: {
	bot: Pick<NewsBotSummary, "picture">;
	size?: keyof typeof SIZES;
	className?: string;
}) {
	const picture = storedPicture(bot.picture);
	return (
		<span
			aria-hidden="true"
			className={cn(
				"flex shrink-0 items-center justify-center overflow-hidden bg-(--news-paper-strong) text-(--news-ink)",
				SIZES[size],
				className
			)}
		>
			{picture ? (
				// biome-ignore lint/performance/noImgElement: a small stored picture, same as avatars
				<img
					alt=""
					className="size-full object-cover"
					decoding="async"
					height={64}
					loading="lazy"
					src={picture}
					width={64}
				/>
			) : (
				<RssIcon />
			)}
		</span>
	);
}

/** The word that says this account is not a person. */
export function BotTag({ className }: { className?: string }) {
	return <span className={cn("news-tag", className)}>News bot</span>;
}

/** The bot's picture as the link to its profile (the post card's avatar). */
export function BotAvatarLink({ bot }: { bot: NewsBotSummary }) {
	const links = useNewsLinks();
	return (
		<Link
			aria-label={bot.name}
			className="shrink-0 self-start rounded-[10px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
			href={links.bot(bot.slug) as Route}
			prefetch={false}
		>
			<BotAvatar bot={bot} />
		</Link>
	);
}

/** Name and tag: the bot's author line. No level, a bot has none. */
export function BotLine({
	bot,
	className,
}: {
	bot: NewsBotSummary;
	className?: string;
}) {
	const links = useNewsLinks();
	return (
		<span className={cn("flex min-w-0 items-center gap-1.5", className)}>
			<Link
				className="truncate font-medium text-sm hover:underline"
				href={links.bot(bot.slug) as Route}
				prefetch={false}
			>
				{bot.name}
			</Link>
			<BotTag />
		</span>
	);
}
