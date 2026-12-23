/*
 * The one layout of a post, a comment and a forum reply (#1416): the picture
 * with the thread line under it, the name with the time and the menu beside
 * it, then the words and the actions. On phones the name has the first line to
 * itself; the level, the guild tag in full (#766) and the time are on the
 * line under it.
 */
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

import { GuildTag } from "@/components/guilds/guild-tag";
import { AuthorLevel, type ShowLevel } from "./author-level";
import type { AuthorSummary } from "./types";

export function PostRow({
	avatar,
	children,
	className,
	heading,
	lineClassName,
	menu,
	stacked,
	showLevel = true,
	when,
}: {
	avatar: ReactNode;
	children?: ReactNode;
	className?: string;
	/** The name and its marks. */
	heading: ReactNode;
	/**
	 * What answers it is right below: a line runs down to the next picture.
	 * The class pulls it across the gap between the rows.
	 */
	lineClassName?: string;
	menu?: ReactNode;
	showLevel?: ShowLevel;
	/**
	 * A player's: the level, guild tag and time go under the name on phones.
	 * Give the name's AuthorLine `stacked` as well.
	 */
	stacked?: Pick<
		AuthorSummary,
		"guild" | "level" | "name" | "rebirths" | "steamId"
	> | null;
	when?: ReactNode;
}) {
	return (
		<div className={cn("flex gap-3", className)}>
			<div className="flex shrink-0 flex-col items-center">
				{avatar}
				{lineClassName ? (
					<span
						aria-hidden="true"
						className={cn(
							"mt-1.5 w-0.5 flex-1 rounded-full bg-foreground/15",
							lineClassName
						)}
					/>
				) : null}
			</div>
			<div className="min-w-0 flex-1">
				<div className="flex items-start justify-between gap-2">
					<div className="min-w-0">
						{heading}
						{stacked ? (
							<p className="flex flex-wrap items-center gap-1 text-muted-foreground text-xs sm:hidden">
								{showLevel ? (
									<AuthorLevel author={stacked} show={showLevel} />
								) : null}
								<GuildTag guild={stacked.guild} link />
								<span aria-hidden="true" className="first:hidden">
									·
								</span>
								{when}
							</p>
						) : null}
					</div>
					<div className="flex shrink-0 items-center gap-1 text-muted-foreground text-xs">
						<span className={cn("contents", stacked && "max-sm:hidden")}>
							{when}
						</span>
						{menu}
					</div>
				</div>
				{children}
			</div>
		</div>
	);
}
