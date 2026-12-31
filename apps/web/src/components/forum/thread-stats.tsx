"use client";
import { plainPlayerName } from "@hype/contracts/colour-codes";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { keepFocusNear } from "@hype/ui/lib/focus-near";
import { cn } from "@hype/ui/lib/utils";
import {
	EyeIcon,
	MessageSquareIcon,
	SmilePlusIcon,
	UsersIcon,
} from "lucide-react";
import Link from "next/link";
import { Num } from "@/components/core/num";
import { Tip } from "@/components/mvm/options/tip";
import { SnowCap } from "@/components/seasonal/snow-cap";
import { PlayerLink } from "@/components/social/profile-hover";
import { TAP_AREA } from "@/lib/tap-area";
import { AuthorAvatar, profileHref } from "./author-chip";
import { EmoteImage } from "./emote-image";
import type { ReactionGroup, ThreadDetail } from "./types";

const NAMES = 15;

function whoReacted({ emote, reactors }: ReactionGroup): string {
	const names = reactors.slice(0, NAMES).map(plainPlayerName).join(", ");
	const more = reactors.length - NAMES;
	return `${names}${more > 0 ? ` and ${more} more` : ""} reacted with :${emote.name}:`;
}

/**
 * The emotes on a thread or a reply, with their counts. Who reacted shows on
 * hover, and on a phone while a finger holds the emote.
 */
export function Reactions({
	canReact,
	className,
	id,
	reactions,
	onToggle,
}: {
	/** False: signed out, or the thread is locked or archived. */
	canReact: boolean;
	className?: string;
	/** The thread or the reply. */
	id: string;
	reactions: ReactionGroup[];
	onToggle: (reaction: ReactionGroup) => void;
}) {
	if (reactions.length === 0) {
		return null;
	}
	return (
		<fieldset
			className={cn("flex flex-wrap gap-1.5 max-md:gap-y-[16px]", className)}
			id={`reactions-${id}`}
		>
			<legend className="sr-only">Reactions</legend>
			{reactions.map((r) => (
				<Tip key={r.emote.id} text={whoReacted(r)}>
					<button
						// Not `disabled`: that would hide who reacted in a locked thread.
						aria-disabled={!canReact}
						aria-pressed={r.mine}
						className={cn(
							"inline-flex h-7 select-none items-center gap-1 rounded-full px-2 text-xs tabular-nums transition-colors [-webkit-touch-callout:none]",
							TAP_AREA,
							r.mine ? "bg-foreground text-background" : "bg-tint",
							canReact && !r.mine && "hover:bg-tint-strong",
							!canReact && "cursor-default"
						)}
						onClick={
							canReact
								? (event) => {
										// The last one to take it back removes the emote.
										keepFocusNear(event);
										onToggle(r);
									}
								: undefined
						}
						type="button"
					>
						<EmoteImage name={r.emote.name} src={r.emote.image} />
						<Num value={r.count} />
					</button>
				</Tip>
			))}
		</fieldset>
	);
}

export function Stats({ detail }: { detail: ThreadDetail }) {
	const { stats } = detail;
	const items = [
		{ icon: EyeIcon, label: "Unique views", value: stats.views },
		{ icon: MessageSquareIcon, label: "Comments", value: stats.comments },
		{ icon: SmilePlusIcon, label: "Reactions", value: stats.reactions },
		{ icon: UsersIcon, label: "Commenters", value: stats.users },
	];
	return (
		<section className="relative space-y-3 rounded-2xl bg-card p-4">
			<SnowCap />
			<dl className="grid grid-cols-4 gap-2 text-center max-sm:gap-1">
				{items.map(({ icon: Icon, label, value }) => (
					<div className="flex flex-col justify-between" key={label}>
						<dt className="flex items-center justify-center gap-1 text-muted-foreground text-xs max-sm:flex-col max-sm:text-[11px]">
							<Icon className="size-3.5" />
							<span>{label}</span>
						</dt>
						<dd className="font-semibold text-lg tabular-nums">
							<Num value={value} />
						</dd>
					</div>
				))}
			</dl>
			{stats.commenters.length > 0 ? (
				<div>
					<p className="text-muted-foreground text-xs">Commenters</p>
					{/* Room above: a worn hat or effect stands out of the picture. */}
					<div className="mt-4 flex flex-wrap gap-x-2.5 gap-y-4">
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
