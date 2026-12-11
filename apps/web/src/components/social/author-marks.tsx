"use client";

import { Avatar, AvatarImage } from "@hype/ui/components/avatar";
import { Badge } from "@hype/ui/components/badge";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { cn } from "@hype/ui/lib/utils";
import { HeartIcon } from "lucide-react";

import { ClassAvatarFallback } from "@/components/core/class-avatar";
import { smallAvatar } from "@/lib/avatar";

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

/**
 * The post author's photo with a heart on it: they liked this comment.
 * `fresh`: it has just happened in front of the viewer, so it pops in.
 */
export function AuthorLiked({
	author,
	fresh = false,
	className,
}: {
	author: Pick<AuthorSummary, "avatar" | "name">;
	fresh?: boolean;
	className?: string;
}) {
	const label = `Liked by the author, ${author.name}`;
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
				<Avatar className="size-5">
					<AvatarImage alt="" src={smallAvatar(author.avatar)} />
					<ClassAvatarFallback seed={author.name} />
				</Avatar>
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
