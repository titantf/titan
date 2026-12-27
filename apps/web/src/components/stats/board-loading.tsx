import type { ReactNode } from "react";

import { PageHeader } from "@/components/site/page-header";
import { LoadingPart } from "@/components/site/skullet";
import { LoadingBlock } from "@/components/stats/loading-block";

/**
 * Two layout touches for the skeleton only: the scope chips' row is a real
 * row from `sm` (the page lets it dissolve into the bar with `sm:contents`,
 * which has no box to measure), and the table rows lose their stripes (a
 * stripe drawn under skeleton blocks reads as a half-painted row).
 */
const SHAPE_FIXES =
	"sm:[&_nav>div]:mx-0 sm:[&_nav>div]:flex sm:[&_nav>div]:gap-1.5 sm:[&_nav>div]:overflow-visible sm:[&_nav>div]:p-0 [&_tbody>tr:nth-child(even)]:bg-transparent";

/**
 * A leaderboard while it loads: that board's own title and text, then its parts
 * drawn from layout samples, every word and number hidden behind skeleton
 * blocks. The title is known before the board is read, so it shows with the
 * page's first paint; under the skeleton it waited for the end of the page, a
 * second longer on a slow phone (#2835). Each
 * board has its own loading.tsx with it, in the order of its page, so nothing
 * moves when the board arrives. One file for all of them would also cover
 * /leaderboards, which must send a visitor on before it draws.
 */
export function BoardLoading({
	children,
	description,
	id,
	title,
}: {
	children: ReactNode;
	description?: string;
	/** Skullet remembers the measured shape under this key: one per board. */
	id: string;
	/** The page's title, for a board that has the standard header. */
	title?: string;
}) {
	return (
		<>
			{title ? <PageHeader description={description} title={title} /> : null}
			<LoadingPart
				className={SHAPE_FIXES}
				id={`leaderboards-${id}`}
				label="Loading the leaderboards"
				loading
				wholePage
			>
				{children}
			</LoadingPart>
		</>
	);
}

/** The top three as one block, as tall as the stage (podium-stage.css). */
export function LoadingPodium() {
	return (
		<LoadingBlock className="mb-6 h-[389px] rounded-[1.125rem] sm:h-[585px]" />
	);
}
