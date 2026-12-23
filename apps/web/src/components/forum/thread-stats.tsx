"use client";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { cn } from "@hype/ui/lib/utils";
import {
	EyeIcon,
	MessageSquareIcon,
	SmilePlusIcon,
	UsersIcon,
} from "lucide-react";
import Link from "next/link";
import { Num } from "@/components/core/num";
import { SnowCap } from "@/components/seasonal/snow-cap";
import { PlayerLink } from "@/components/social/profile-hover";
import { TAP_AREA } from "@/lib/tap-area";
import { AuthorAvatar, profileHref } from "./author-chip";
import { EmoteImage } from "./emote-image";
import type { ReactionGroup, ThreadDetail } from "./types";

export function Reactions({
	threadId,
	reactions,
	signedIn,
	onToggle,
}: {
	threadId: string;
	reactions: ReactionGroup[];
	signedIn: boolean;
	onToggle: (emoteId: string) => void;
}) {
	if (reactions.length === 0) {
		return null;
	}
	return (
		<fieldset
			className="flex flex-wrap gap-1.5 max-md:gap-y-[16px]"
			id={`reactions-${threadId}`}
		>
			<legend className="sr-only">Reactions</legend>
			{reactions.map((r) => (
				<Tooltip key={r.emote.id}>
					<TooltipTrigger
						render={
							<button
								aria-pressed={r.mine}
								className={cn(
									"inline-flex h-7 items-center gap-1 rounded-full px-2 text-xs tabular-nums transition-colors",
									TAP_AREA,
									r.mine
										? "bg-foreground text-background"
										: "bg-tint hover:bg-tint-strong",
									!signedIn && "cursor-default"
								)}
								disabled={!signedIn}
								onClick={() => onToggle(r.emote.id)}
								type="button"
							/>
						}
					>
						<EmoteImage name={r.emote.name} src={r.emote.image} />
						<Num value={r.count} />
					</TooltipTrigger>
					<TooltipContent className="max-w-64">
						{r.reactors.slice(0, 15).join(", ")}
						{r.reactors.length > 15
							? ` and ${r.reactors.length - 15} more`
							: ""}{" "}
						reacted with :{r.emote.name}:
					</TooltipContent>
				</Tooltip>
			))}
		</fieldset>
	);
}

export function Stats({ detail }: { detail: ThreadDetail }) {
	const { stats } = detail;
	const items = [
		{ icon: EyeIcon, label: "Unique Views", value: stats.views },
		{ icon: MessageSquareIcon, label: "Comments", value: stats.comments },
		{ icon: SmilePlusIcon, label: "Reactions", value: stats.reactions },
		{ icon: UsersIcon, label: "Commenters", value: stats.users },
	];
	return (
		<section className="relative space-y-3 rounded-2xl bg-card p-4">
			<SnowCap />
			<dl className="grid grid-cols-4 gap-2 text-center">
				{items.map(({ icon: Icon, label, value }) => (
					<div key={label}>
						<dt className="flex items-center justify-center gap-1 text-muted-foreground text-xs">
							<Icon className="size-3.5" />
							<span className="hidden sm:inline">{label}</span>
						</dt>
						<dd className="font-semibold text-lg tabular-nums">
							<Num value={value} />
						</dd>
					</div>
				))}
			</dl>
			{stats.commenters.length > 0 ? (
				<div className="space-y-1.5">
					<p className="text-muted-foreground text-xs">Commenters</p>
					<div className="flex flex-wrap gap-1.5">
						{stats.commenters.map(({ author, comments }) =>
							author.steamId ? (
								<PlayerLink
									aria-label={author.name}
									className="relative"
									key={author.id}
									steamId={author.steamId}
								>
									<AuthorAvatar author={author} className="size-7" />
									{comments > 1 ? (
										<span className="absolute -top-1 -right-1 rounded-full bg-foreground px-1 text-[9px] text-background tabular-nums">
											{comments}
										</span>
									) : null}
								</PlayerLink>
							) : (
								<Tooltip key={author.id}>
									<TooltipTrigger
										render={
											<Link
												aria-label={author.name}
												className="relative"
												href={profileHref(author)}
												prefetch={false}
											/>
										}
									>
										<AuthorAvatar author={author} className="size-7" />
										{comments > 1 ? (
											<span className="absolute -top-1 -right-1 rounded-full bg-foreground px-1 text-[9px] text-background tabular-nums">
												{comments}
											</span>
										) : null}
									</TooltipTrigger>
									<TooltipContent>{author.name}</TooltipContent>
								</Tooltip>
							)
						)}
					</div>
				</div>
			) : null}
		</section>
	);
}
