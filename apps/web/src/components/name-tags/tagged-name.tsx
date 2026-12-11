import { runsOfTag } from "@hype/contracts/name-tags";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";

import { ColouredRuns } from "./coloured-text";
import type { TagShow } from "./name-fit";
import { siteListFit } from "./name-fit";
import type { NameTag, NameTags } from "./types";

/**
 * One name tag in its legacy colours (`ColouredRuns`): each coloured run as the
 * game draws it, on TF2's chat fill in a theme that cannot carry them. The
 * one tag look of the site: profile header, chat, forum, leaderboards,
 * search, friends and the titles page all reach it through `PlayerName`.
 */
export function NameTagText({
	className,
	tag,
}: {
	className?: string;
	tag: NameTag;
}) {
	return (
		<ColouredRuns
			className={className}
			plainClassName="text-muted-foreground"
			runs={runsOfTag(tag)}
		/>
	);
}

/** A tag beside the name, with the space on the name's side. */
function TagText({
	className,
	show,
	side,
	tag,
}: {
	className?: string;
	show: TagShow;
	side: "front" | "back";
	tag: NameTag;
}) {
	return (
		<span
			className={cn(show === "wide" && "max-sm:hidden", className)}
			data-name-tag={side}
		>
			{side === "back" ? " " : null}
			<NameTagText tag={tag} />
			{side === "front" ? " " : null}
		</span>
	);
}

/** A tag in a one-line row: never shrinks, keeps the space beside the name. */
const ROW_TAG = "shrink-0 whitespace-pre";

/**
 * Front tag, name, back tag, in reading order. Drawn by `PlayerName`, the one
 * place every name on the site goes through.
 *
 * On a profile everything shows (the header wraps). In a list row the tags
 * follow `siteListFit`: left out when the line is too long, on phones first.
 * `name` is the plain text of `children`, for counting.
 *
 * `siteListFit` counts letters, and a row's real width also depends on what
 * else sits in it (level, time, buttons). So the row itself has the last
 * word: both boxes are one line high and wrap, and what wraps is out of
 * sight. The tag after the name goes first, then the one before it (it wraps
 * above the name, `content-end` keeps the name's line), and only then is the
 * name cut with "…". A tag shows whole or not at all, and the name is never
 * cut while a tag shows.
 */
export function TaggedName({
	children,
	name,
	roomy = false,
	tags,
}: {
	children: ReactNode;
	name: string;
	/** A place with room for everything (profile header). */
	roomy?: boolean;
	tags: NameTags;
}) {
	if (roomy) {
		return (
			<>
				{tags.front ? (
					<TagText show="always" side="front" tag={tags.front} />
				) : null}
				{children}
				{tags.back ? (
					<TagText show="always" side="back" tag={tags.back} />
				) : null}
			</>
		);
	}
	const fit = siteListFit(tags, name);
	return (
		<span className="inline-flex h-[1lh] max-w-full flex-wrap overflow-hidden align-bottom">
			<span className="flex h-[1lh] min-w-0 flex-wrap content-end overflow-hidden">
				{tags.front && fit.front !== "never" ? (
					<TagText
						className={ROW_TAG}
						show={fit.front}
						side="front"
						tag={tags.front}
					/>
				) : null}
				<span className="min-w-0 truncate" data-name-text="">
					{children}
				</span>
			</span>
			{tags.back && fit.back !== "never" ? (
				<TagText
					className={ROW_TAG}
					show={fit.back}
					side="back"
					tag={tags.back}
				/>
			) : null}
		</span>
	);
}
