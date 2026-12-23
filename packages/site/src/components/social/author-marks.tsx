"use client";

import { plainPlayerName } from "@hype/contracts/colour-codes";
import { Badge } from "@hype/ui/components/badge";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { cn } from "@hype/ui/lib/utils";
import { HeartIcon } from "lucide-react";

import { PlayerPicture } from "@/components/player/player-picture";

import type { AuthorSummary } from "./types";

/** Beside the name on a comment written by the author of the post. */
export function PostAuthorBadge() {
	return (
		<Badge
			className="h-4 shrink-0 bg-brand/15 px-1.5 font-bold text-[10px] text-brand-text"
			variant="secondary"
		>
			Author
		</Badge>
	);
}

/** Beside the name on the reply marked as a forum thread's answer (#1238). */
export function AnswerBadge() {
	return (
		<Badge
			className="h-4 shrink-0 bg-success/15 px-1.5 font-bold text-[10px] text-success"
			variant="secondary"
		>
			Answer
		</Badge>
	);
}

/**
 * The post author's photo with a heart on it: they liked this comment.
 * `fresh`: it has just happened in front of the viewer, so it pops in.
 */
export function AuthorLiked({
	author,
	fresh = false,
	className,
}: {
	author: Pick<AuthorSummary, "avatar" | "name"> &
		Partial<Pick<AuthorSummary, "steamId">>;
	fresh?: boolean;
	className?: string;
}) {
	const label = `Liked by the author, ${plainPlayerName(author.name)}`;
	return (
		<Tooltip>
			<TooltipTrigger
				render={
					<span
						aria-label={label}
						className={cn(
							"relative inline-flex shrink-0",
							fresh &&
								"motion-safe:zoom-in-50 motion-safe:fade-in motion-safe:animate-in motion-safe:duration-300",
							className
						)}
						role="img"
					/>
				}
			>
				<PlayerPicture className="size-5" player={author} />
				<span className="absolute -right-1.5 -bottom-1 flex size-3.5 items-center justify-center rounded-full bg-background">
					<HeartIcon
						aria-hidden="true"
						className="size-2.5 fill-(--like) text-(--like)"
					/>
				</span>
			</TooltipTrigger>
			<TooltipContent>{label}</TooltipContent>
		</Tooltip>
	);
}
