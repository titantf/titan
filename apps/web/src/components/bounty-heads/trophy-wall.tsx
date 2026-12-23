import type { HeadLook } from "@hype/contracts/bounty-head";
import type { BountyClaimRow } from "@hype/contracts/stats";
import { cn } from "@hype/ui/lib/utils";

import { Credits } from "@/components/core/num";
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

/** The Bounties board's trophy wall: the latest heads and who took them. */
export function TrophyWall({ rows }: { rows: ReturnType<typeof wallRows> }) {
	return (
		<ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
			{rows.map((row, index) => (
				<li
					className={cn(
						"min-w-0 rounded-2xl bg-card p-2 text-center sm:p-3",
						index >= PHONE_WALL && "max-sm:hidden"
					)}
					key={`${row.hunter.steamId}-${row.target.steamId}-${row.claimedAt}`}
				>
					<HeadArt
						className="aspect-square"
						label={`The head of ${row.target.name}`}
						look={row.head}
					/>
					<PlayerLink
						className="mt-1 block truncate font-semibold text-sm hover:underline"
						steamId={row.target.steamId}
					>
						{row.target.name}
					</PlayerLink>
					<Credits cents={row.cents} className="text-sm text-success" />
					<p className="truncate text-muted-foreground text-xs">
						taken by{" "}
						<PlayerLink
							className="hover:underline"
							steamId={row.hunter.steamId}
						>
							{row.hunter.name}
						</PlayerLink>
					</p>
				</li>
			))}
		</ul>
	);
}
