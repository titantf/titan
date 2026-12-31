"use client";

import type { TitlesBoardRow } from "@hype/contracts/titles-board";
import { titleDef } from "@hype/contracts/titles-catalog";

import { Num } from "@/components/core/num";
import { type Column, DataTable } from "@/components/stats/data-table";
import {
	mine,
	player,
	useMySteamId,
} from "@/components/stats/leaderboard-tables";

import { TitleChip } from "./title-chip";

const columns = (me: string | null): Column<TitlesBoardRow>[] => [
	{
		align: "right",
		cell: (r) => <span className="text-muted-foreground">{r.place}</span>,
		className: "w-8",
		fit: "always",
		header: "#",
		id: "place",
		sort: (r) => r.place,
		width: 36,
	},
	// The level has its own column here.
	player(me, false),
	// Before the level, and on every screen: the board ranks by it.
	{
		align: "right",
		cell: (r) => <Num value={r.count} />,
		fit: "always",
		header: "Titles",
		id: "count",
		sort: (r) => r.count,
	},
	{
		align: "right",
		cell: (r) => <Num value={r.player.level} />,
		header: "Level",
		id: "level",
		sort: (r) => r.player.level,
	},
	{
		cell: (r) => (
			<span className="inline-flex items-center gap-2">
				<TitleChip label title={{ id: r.best.id }} />
				{r.best.times > 1 ? (
					<span className="text-muted-foreground text-xs">
						× <Num value={r.best.times} />
					</span>
				) : null}
			</span>
		),
		header: "Rarest title",
		id: "best",
		sort: (r) => titleDef(r.best.id)?.name ?? r.best.id,
		width: 220,
	},
];

/** The Most titles board: every listed player, in place order. */
export function TitlesBoardTable({ rows }: { rows: TitlesBoardRow[] }) {
	const me = useMySteamId();
	return (
		<DataTable
			caption="Players with the most titles"
			columns={columns(me)}
			defaultSort={{ id: "place" }}
			empty="Nobody has earned a title yet."
			name="titles"
			pageSize={50}
			rowClassName={mine(me)}
			rowKey={(r) => r.player.steamId}
			rows={rows}
			search={(r) => r.player.name}
			searchPlaceholder="Filter players…"
		/>
	);
}
