import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

/**
 * A finished game in a history list: its name with the hash under it, what was
 * at stake, who won and when. It follows the width of the list (the parent is
 * the `@container`): in a narrow one the winner and the hash get lines of their
 * own, so a name is never squeezed by the hash or the stake beside it.
 */
export function HistoryRow({
	amount,
	chance,
	hash,
	hashHref,
	name,
	time,
	winner,
}: {
	amount: ReactNode;
	/** How likely the win was, where the game tells it. */
	chance?: ReactNode;
	hash: string;
	hashHref: Route;
	name: ReactNode;
	time: ReactNode;
	winner: ReactNode;
}) {
	return (
		<div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-4 py-3 @3xl:grid-cols-[minmax(0,1fr)_7rem_minmax(0,1.2fr)_3.5rem_6.5rem] @3xl:gap-y-0.5">
			<div className="flex min-w-0 items-center gap-2">{name}</div>
			<div className="justify-self-end @3xl:row-span-2 @3xl:justify-self-auto">
				{amount}
			</div>
			<div className="col-span-2 flex min-w-0 items-center justify-between gap-3 @3xl:contents">
				<div className="flex min-w-0 items-center gap-2 @3xl:row-span-2">
					{winner}
				</div>
				<div className="shrink-0 text-right text-muted-foreground text-xs tabular-nums @3xl:row-span-2">
					{chance}
				</div>
			</div>
			<Link
				className="min-w-0 truncate text-muted-foreground text-xs hover:underline @3xl:col-start-1 @3xl:row-start-2"
				href={hashHref}
				title={hash}
			>
				{hash || "Error fetching hash"}
			</Link>
			<div className="whitespace-nowrap text-right text-muted-foreground text-xs @3xl:col-start-5 @3xl:row-span-2 @3xl:row-start-1">
				{time}
			</div>
		</div>
	);
}
