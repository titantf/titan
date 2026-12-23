// The titles players keep (season, leaderboard and event titles, #744), under
// the ones that change hands on /titles.
import type {
	TitleHolderKind,
	TitleHoldersRow,
} from "@hype/contracts/title-holders";

import {
	Holder,
	Since,
	TitleMark,
	TitleName,
	UnnamedHolders,
} from "./title-holders";

const KIND_LABEL: Record<TitleHolderKind, string> = {
	daily: "Title of the day",
	event: "Event title",
	leaderboard: "Leaderboard title",
	region: "Region owner this week",
	season: "Season title",
};

const playersWord = (count: number) =>
	count === 1 ? "1 player" : `${count} players`;

/** Holders not named: private profiles and those past the list. */
const hiddenHolders = (row: TitleHoldersRow) =>
	Math.max(0, row.count - row.holders.length);

function HolderRow({ row }: { row: TitleHoldersRow }) {
	const hidden = hiddenHolders(row);
	return (
		<li className="flex gap-3 rounded-2xl bg-muted/60 p-4">
			<TitleMark row={row} />
			<div className="min-w-0 flex-1">
				<div className="flex flex-wrap items-baseline gap-x-2">
					<TitleName className="text-base" row={row} />
					<span className="text-muted-foreground text-xs">
						{KIND_LABEL[row.kind]}
						{row.count > 1 ? `, ${playersWord(row.count)}` : null}
					</span>
				</div>
				<ul className="mt-2 flex flex-wrap gap-x-5 gap-y-2 text-muted-foreground text-sm">
					{row.holders.map((entry) => (
						<li
							className="flex min-w-0 items-center gap-1.5"
							key={entry.player.steamId}
						>
							<Holder entry={entry} large />
							<span aria-hidden="true">·</span>
							<Since iso={entry.since} />
						</li>
					))}
					{hidden > 0 ? (
						<li className="flex min-w-0 items-center gap-1.5">
							{row.holders.length > 0 ? (
								<span>and {playersWord(hidden)} more</span>
							) : (
								<>
									<UnnamedHolders count={hidden} />
									<span aria-hidden="true">·</span>
									<Since iso={row.since} />
								</>
							)}
						</li>
					) : null}
				</ul>
			</div>
		</li>
	);
}

/** Kinds that change hands every day or week: the page's own plaques. */
const MOVING: readonly TitleHolderKind[] = ["daily", "region"];

/** Every title someone keeps, its holders and since when; nothing without one. */
export function EarnedTitles({ rows }: { rows: TitleHoldersRow[] }) {
	const earned = rows.filter((row) => !MOVING.includes(row.kind));
	if (earned.length === 0) {
		return null;
	}
	return (
		<section className="mt-10 space-y-3">
			<div className="space-y-1">
				<h2 className="font-display font-extrabold text-2xl uppercase leading-none">
					Earned titles
				</h2>
				<p className="max-w-prose text-[15px] text-muted-foreground">
					Won in a season, on a leaderboard or at an event. These stay with
					their holders.
				</p>
			</div>
			<ul className="space-y-2">
				{earned.map((row) => (
					<HolderRow key={row.id} row={row} />
				))}
			</ul>
		</section>
	);
}
