import { NotebookPenIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { FeedPost } from "./types";

/**
 * The line over a post written in a player's guestbook (#1552): whose it is,
 * with a link to that guestbook. Not shown in the guestbook itself.
 */
export function GuestbookLine({
	guestbook,
}: {
	guestbook: NonNullable<FeedPost["guestbook"]>;
}) {
	return (
		<div
			className="-mb-2 flex min-h-6 items-center gap-1.5 px-4 pt-3 text-muted-foreground text-xs"
			data-guestbook-line=""
		>
			<NotebookPenIcon aria-hidden="true" className="size-3.5 shrink-0" />
			<Link
				className="min-w-0 truncate hover:underline focus-visible:outline-2 focus-visible:outline-ring"
				href={`/u/${guestbook.steamId}?tab=comments#profile-tabs` as Route}
			>
				In{" "}
				<span className="font-semibold text-foreground">@{guestbook.name}</span>
				's guestbook
			</Link>
		</div>
	);
}
