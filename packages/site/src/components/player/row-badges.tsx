import type { ComponentProps, ReactNode } from "react";

import { PlayerLevel, PlayerMarksOf, PlayerRole } from "./player-level";

/**
 * The badges after a name in a narrow row. The name comes first (#766, #1669):
 * it takes the room it needs, and the badges stand in what is left. One that
 * does not fit is left out whole (it wraps to a hidden second line), the last
 * one first. Only then is the name cut, so give the name `min-w-0 truncate`.
 * On a touch screen the line is 24px high, as it cuts off the area around a
 * badge that takes the tap (TAP_LINE).
 */
export function RowBadges({ children }: { children: ReactNode }) {
	return (
		<span className="flex h-6 min-w-0 shrink-[99999] flex-wrap items-center gap-x-2 overflow-hidden pointer-coarse:-my-[2px] pointer-coarse:h-[24px]">
			{/* Nothing wide, first on the line: the first thing on a line never
			    wraps, so with this one every badge can. */}
			<span aria-hidden className="-me-2 h-6 w-0 pointer-coarse:h-[24px]" />
			{children}
		</span>
	);
}

/**
 * A player's badges after their name, as `RowBadges`: the role's symbol and the
 * career level, then the Contributor mark and the guild tag. Takes what
 * `PlayerLevel` takes; `showLevel` is false for a row that shows the level
 * elsewhere.
 */
export function PlayerBadges({
	marks = true,
	showLevel = true,
	steamId,
	...level
}: Pick<
	ComponentProps<typeof PlayerLevel>,
	"level" | "marks" | "rebirths" | "steamId"
> & {
	showLevel?: boolean;
}) {
	return (
		<RowBadges>
			{showLevel ? (
				<PlayerLevel {...level} marks={false} steamId={steamId} />
			) : (
				<PlayerRole steamId={steamId} />
			)}
			{marks ? <PlayerMarksOf marks={marks} steamId={steamId} /> : null}
		</RowBadges>
	);
}
