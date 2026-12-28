"use client";

import type { PlaytimeRow, RichestRow } from "@hype/contracts/stats";
import { Credits } from "@/components/core/num";
import { type Column, DataTable } from "./data-table";
import { formatHours } from "./format";
import { mine, num, player, rank, useMySteamId } from "./leaderboard-tables";
import { PlayerCell, SteamName } from "./player-cell";

/* ------------------------------ time played ------------------------------- */

/**
 * A Time played row: the player card, or the bare SteamID without a site
 * profile.
 */
function PlaytimePlayer({ me, row }: { me: string | null; row: PlaytimeRow }) {
	if (!row.player) {
		return (
			<span className="text-muted-foreground">
				<SteamName name={row.steamId} steamId={row.steamId} />
			</span>
		);
	}
	return me === row.steamId ? (
		<span className="flex min-w-0 items-center gap-2">
			<PlayerCell player={row.player} />
			<span className="shrink-0 rounded-full bg-brand px-1.5 py-0.5 font-bold text-[10px] text-brand-foreground uppercase leading-none">
				You
			</span>
		</span>
	) : (
		<PlayerCell player={row.player} />
	);
}

const minePlaytime =
	(steamId: string | null) =>
	(r: PlaytimeRow): string | undefined =>
		steamId && r.steamId === steamId ? "[&>td]:bg-brand/15" : undefined;

/** Time played (this week or all time) in hours, most first. */
export function PlaytimeTable({
	caption,
	empty,
	name = "playtime",
	rows,
}: {
	caption: string;
	empty: string;
	/** Its own name when it is not the board: its order is saved under it. */
	name?: string;
	rows: PlaytimeRow[];
}) {
	const me = useMySteamId();
	const columns: Column<PlaytimeRow>[] = [
		rank(),
		{
			cell: (r) => <PlaytimePlayer me={me} row={r} />,
			// On a phone the name column takes the room the others leave and
			// clips what is left over sideways (hats still show above), so nothing
			// runs into the hours (#766).
			className:
				"max-w-56 max-sm:w-full max-sm:min-w-0 max-sm:max-w-0 max-sm:overflow-x-clip",
			header: "Name",
			id: "name",
			sort: (r) => (r.player?.name ?? r.steamId).toLowerCase(),
		},
		{
			align: "right",
			cell: (r) => (
				<span className="font-semibold tabular-nums">
					{formatHours(r.seconds)}
				</span>
			),
			// Its own column on a phone, as wide as the hours, with a gap.
			className: "max-sm:w-px max-sm:pl-4",
			header: "Hours",
			id: "hours",
			sort: (r) => r.seconds,
		},
	];
	return (
		<DataTable
			caption={caption}
			columns={columns}
			defaultSort={{ desc: false, id: "rank" }}
			empty={empty}
			name={name}
			pageSize={25}
			rowClassName={minePlaytime(me)}
			rowKey={(r) => r.steamId}
			rows={rows}
		/>
	);
}

/* --------------------------------- richest -------------------------------- */

const cents = (v: number | null) => <Credits cents={v ?? 0} />;

/** Net worth (the in-game `!networth`): credits plus the value of the items. */
export function RichestTable({ rows }: { rows: RichestRow[] }) {
	const me = useMySteamId();
	const columns: Column<RichestRow>[] = [
		rank(),
		player(me),
		{
			...num(
				"total",
				"Net worth",
				(r: RichestRow) => r.totalCents,
				(v) => <b>{cents(v)}</b>
			),
			width: 90,
		},
		{
			...num("credits", "Credits", (r: RichestRow) => r.creditsCents, cents),
			width: 90,
		},
		{
			...num("items", "Items value", (r: RichestRow) => r.itemsCents, cents),
			width: 90,
		},
	];
	return (
		<DataTable
			caption="Richest players"
			columns={columns}
			defaultSort={{ desc: true, id: "total" }}
			empty="No players to show yet."
			name="richest"
			pageSize={25}
			rowClassName={mine(me)}
			rowKey={(r) => r.player.steamId}
			rows={rows}
		/>
	);
}
