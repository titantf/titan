"use client";

import { roleMarkOf } from "@hype/contracts/role-marks";
import { cn } from "@hype/ui/lib/utils";

import { CareerLevelChip } from "@/components/rebirth/career-level-chip";
import { PlayerMarks } from "@/components/social/player-marks";
import { RoleMark } from "@/components/social/role-mark";
import { type LevelTag, usePlayerLevel } from "./player-levels";

/** The staff or Titan+ symbol of what was read; nothing for other players. */
function RoleSymbol({
	className,
	tag,
}: {
	className?: string;
	tag: LevelTag | null | undefined;
}) {
	return tag?.badge ? (
		<RoleMark className={className} kind={roleMarkOf(tag.badge)} />
	) : null;
}

/**
 * Only the staff or Titan+ symbol beside a name (#1502), for a row that shows
 * the level elsewhere. Read by `steamId` with the levels of the other rows.
 */
export function PlayerRole({
	className,
	steamId,
}: {
	className?: string;
	steamId?: string | null;
}) {
	return <RoleSymbol className={className} tag={usePlayerLevel(steamId)} />;
}

/**
 * The career level next to a player's name, in the site's one level display.
 * Give it the level when the row's data has it; without one it is read by
 * `steamId`, together with the levels of the other rows (player-levels.ts).
 * A player with no level to show gets nothing.
 *
 * The staff or Titan+ symbol comes before it (#1502), read with the levels;
 * `symbol` is false for a row that draws it from its own data.
 *
 * The Contributor mark and the guild tag come after it (#766), read with the
 * levels, so a list never fetches them itself. The tag is no link here: most
 * rows are one already. `marks="icon"` keeps only the guild's emblem, for a
 * tile or a narrow list; false is for a row that draws the marks from its own
 * data and for a guild's own pages, where everyone has the same tag.
 *
 * It never shrinks: the name beside it is what gets cut with "…" on a phone.
 * With `drop` (a phone row where the name wins, #766) it is the other way
 * round: it gives up the number, then the badge (`CareerLevelChip`).
 */
export function PlayerLevel({
	className,
	drop = false,
	level,
	marks = true,
	rebirths,
	steamId,
	symbol = true,
}: {
	className?: string;
	drop?: boolean;
	level?: number | null;
	marks?: boolean | "icon";
	rebirths?: number | null;
	steamId?: string | null;
	symbol?: boolean;
}) {
	const known = typeof level === "number";
	const read = usePlayerLevel(known && !(marks || symbol) ? null : steamId);
	const shown = known ? { level, rebirths } : read;
	if (shown === undefined) {
		// The room of a two-digit level, so the row does not move when it comes.
		return (
			<span
				aria-hidden="true"
				className={cn(
					"inline-block h-4 w-8 shrink-0",
					drop && "max-sm:min-w-0 max-sm:shrink",
					className
				)}
			/>
		);
	}
	if (!shown) {
		return null;
	}
	const chip = (
		<CareerLevelChip
			className={marks ? undefined : className}
			drop={drop}
			level={shown.level}
			rebirths={shown.rebirths}
			steamId={steamId}
		/>
	);
	return marks ? (
		<span
			className={cn("inline-flex shrink-0 items-center gap-1.5", className)}
		>
			{symbol ? <RoleSymbol tag={read} /> : null}
			{chip}
			{read ? (
				<PlayerMarks icon={marks === "icon"} link={false} player={read} />
			) : null}
		</span>
	) : (
		<>
			{symbol ? <RoleSymbol tag={read} /> : null}
			{chip}
		</>
	);
}
