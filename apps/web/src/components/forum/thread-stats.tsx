"use client";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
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
import { AuthorAvatar, profileHref } from "./author-chip";
import type { ThreadDetail } from "./types";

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
