import type { EmoteItem } from "@hype/contracts/chat";
import { cn } from "@hype/ui/lib/utils";
import { StarIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Num } from "@/components/core/num";
import { Highlight } from "@/components/site/highlight";
import { RelativeTime } from "@/components/site/relative-time";
import { formatDateTime } from "@/lib/format";

import { AuthorAvatar, AuthorName, LevelPill, RoleBadge } from "./author";
import { EmoteImage } from "./emote-text";

export function When({ iso }: { iso: string }) {
	return (
		<span
			className="whitespace-nowrap text-muted-foreground"
			suppressHydrationWarning
			title={formatDateTime(iso)}
		>
			<RelativeTime date={iso} />
		</span>
	);
}

export function EmoteCell({
	emote,
	words = [],
}: {
	emote: EmoteItem;
	/** Searched words to mark in the name and description. */
	words?: readonly string[];
}) {
	return (
		<div className="flex items-start gap-2.5">
			<EmoteImage className="size-8" name={emote.name} src={emote.image} />
			<div className="min-w-0">
				<p className="font-medium font-mono text-sm">
					:<Highlight text={emote.name} words={words} />:
				</p>
				<p className="line-clamp-2 whitespace-pre-wrap text-muted-foreground text-xs">
					{emote.description ? (
						<Highlight text={emote.description} words={words} />
					) : (
						"No description."
					)}
				</p>
			</div>
		</div>
	);
}

export function Submitter({ emote }: { emote: EmoteItem }) {
	return (
		<span className="flex items-center gap-2">
			<AuthorAvatar author={emote.creator} size="sm" />
			<AuthorName author={emote.creator} className="truncate" />
			<RoleBadge badge={emote.creator.badge} />
			<LevelPill author={emote.creator} />
		</span>
	);
}

export function Favourites({ emote }: { emote: EmoteItem }) {
	return (
		<span className="inline-flex items-center gap-1 font-mono tabular-nums">
			<StarIcon className="size-3.5" /> <Num value={emote.favourites} />
		</span>
	);
}

export function Section({
	title,
	children,
	className,
}: {
	title: ReactNode;
	children: ReactNode;
	className?: string;
}) {
	return (
		<section className="space-y-2">
			<h2 className={cn("font-semibold text-sm", className)}>{title}</h2>
			<div className="overflow-x-auto rounded-lg bg-tint">{children}</div>
		</section>
	);
}
