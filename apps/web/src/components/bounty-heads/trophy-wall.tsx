import type { HeadLook } from "@hype/contracts/bounty-head";
import type { BountyClaimRow } from "@hype/contracts/stats";
import { cn } from "@hype/ui/lib/utils";

import { Credits } from "@/components/core/num";
import { PlayerRole } from "@/components/player/player-level";
import { PlayerLink } from "@/components/social/profile-hover";

import { HeadArt } from "./head-art";

/** Two rows on a wide screen. */
const WALL = 12;
/** Two rows on a phone. */
const PHONE_WALL = 6;

/** The newest claims whose head was kept, as many as the wall holds. */
export const wallRows = (rows: readonly BountyClaimRow[]) =>
	rows
		.flatMap((row): (BountyClaimRow & { head: HeadLook })[] =>
			row.head ? [{ ...row, head: row.head }] : []
		)
		.slice(0, WALL);

/**
 * The Bounties board's trophy wall: the latest heads and who took them. The
 * cards of one row share their four lines, so the amounts stand level when a
 * name has its marks under it.
 */
export function TrophyWall({ rows }: { rows: ReturnType<typeof wallRows> }) {
	return (
		<ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
			{rows.map((row, index) => (
				<li
					className={cn(
						"row-span-4 grid min-w-0 grid-cols-1 grid-rows-subgrid gap-y-0 rounded-2xl bg-card p-2 text-center sm:p-3",
						index >= PHONE_WALL && "max-sm:hidden"
					)}
					key={`${row.hunter.steamId}-${row.target.steamId}-${row.claimedAt}`}
				>
					{/* The picture fills its box, so the box has the shape. */}
					<div className="aspect-square w-full">
						<HeadArt label={`The head of ${row.target.name}`} look={row.head} />
					</div>
					{/* In a narrow tile the marks go under the name, not over it. */}
					<div className="mt-1 flex flex-wrap content-start items-center justify-center gap-x-1">
						<PlayerLink
							className="min-w-0 max-w-full truncate font-semibold text-sm hover:underline"
							steamId={row.target.steamId}
						>
							{row.target.name}
						</PlayerLink>
						<PlayerRole marks="icon" steamId={row.target.steamId} />
					</div>
					<div>
						<Credits cents={row.cents} className="text-sm text-success" />
					</div>
					<p className="flex flex-wrap content-start items-center justify-center gap-x-1 text-muted-foreground text-xs">
						taken by{" "}
						<PlayerLink
							className="min-w-0 max-w-full truncate hover:underline"
							steamId={row.hunter.steamId}
						>
							{row.hunter.name}
						</PlayerLink>
						<PlayerRole marks="icon" steamId={row.hunter.steamId} />
					</p>
				</li>
			))}
		</ul>
	);
}
