"use client";

// The two ranked tables of the Bounties board without the drawn heads: its
// loading screen measures them, and a page downloads the scripts of its
// loading screen apart from its own (web bundle budget, #966).

import type { BountyHunterRow, BountyTargetRow } from "@hype/contracts/stats";
import type { ReactNode } from "react";
import { Credits, Num } from "@/components/core/num";
import { PlayerPicture } from "@/components/player/player-picture";
import { RelativeTime } from "@/components/site/relative-time";
import { type Column, DataTable } from "./data-table";
import { mine, player, rank, useMySteamId } from "./leaderboard-tables";

const searchPlayer = (r: { player: { name: string } }) => r.player.name;

/** The avatar of a wanted player whose head is not known or cannot be drawn. */
export function WantedAvatar({ row }: { row: BountyTargetRow }) {
	return <PlayerPicture className="size-7" player={row.player} />;
}

const avatarOf = (row: BountyTargetRow) => <WantedAvatar row={row} />;

/** The box before a name: one size, so the rows of both tables stand level. */
function PictureBox({ children }: { children: ReactNode }) {
	return (
		<span
			aria-hidden
			className="flex size-9 shrink-0 items-center justify-center"
		>
			{children}
		</span>
	);
}

/** Players with open bounties on them, biggest reward first (in-game `!bounty`). */
export function WantedTable({
	head = avatarOf,
	rows,
}: {
	/** What stands in the box before the name: the avatar without it. */
	head?: (row: BountyTargetRow) => ReactNode;
	rows: BountyTargetRow[];
}) {
	const me = useMySteamId();
	const columns: Column<BountyTargetRow>[] = [
		rank(),
		player<BountyTargetRow>(me, true, (r) => (
			<PictureBox>{head(r)}</PictureBox>
		)),
		{
			align: "right",
			cell: (r) => <Num value={r.bounties} />,
			header: "Bounties",
			id: "bounties",
			sort: (r) => r.bounties,
		},
		{
			align: "right",
			cell: (r) => <Credits cents={r.totalCents} className="text-success" />,
			header: "Reward",
			id: "reward",
			sort: (r) => r.totalCents,
			width: 84,
		},
		{
			align: "right",
			cell: (r) =>
				r.lastPlacedAt ? (
					<RelativeTime
						className="text-muted-foreground"
						date={r.lastPlacedAt}
						withTitle
					/>
				) : null,
			header: "Last placed",
			id: "placed",
			sort: (r) => r.lastPlacedAt,
			width: 96,
		},
	];
	return (
		<DataTable
			caption="Most wanted players"
			columns={columns}
			defaultSort={{ desc: true, id: "reward" }}
			empty="No open bounties right now. Type !bounty on a server to place one."
			name="wanted"
			pageSize={25}
			rowClassName={mine(me)}
			rowKey={(r) => r.player.steamId}
			rows={rows}
			search={searchPlayer}
		/>
	);
}

/** Players by the bounty credits they collected. */
export function HuntersTable({ rows }: { rows: BountyHunterRow[] }) {
	const me = useMySteamId();
	const columns: Column<BountyHunterRow>[] = [
		rank(),
		player<BountyHunterRow>(me, true, (r) => (
			<PictureBox>
				<PlayerPicture className="size-7" player={r.player} />
			</PictureBox>
		)),
		{
			align: "right",
			cell: (r) => <Num value={r.kills} />,
			header: "Kills",
			id: "kills",
			sort: (r) => r.kills,
		},
		{
			align: "right",
			cell: (r) => <Num value={r.bounties} />,
			header: "Bounties",
			id: "bounties",
			sort: (r) => r.bounties,
		},
		{
			align: "right",
			cell: (r) => <Num value={r.heads} />,
			header: "Heads",
			id: "heads",
			sort: (r) => r.heads,
		},
		{
			align: "right",
			cell: (r) => (
				<Credits cents={r.collectedCents} className="text-success" />
			),
			header: "Collected",
			id: "collected",
			sort: (r) => r.collectedCents,
			width: 84,
		},
	];
	return (
		<DataTable
			caption="Top bounty hunters"
			columns={columns}
			defaultSort={{ desc: true, id: "collected" }}
			empty="Nobody has collected a bounty yet."
			name="bounty-hunters"
			pageSize={25}
			rowClassName={mine(me)}
			rowKey={(r) => r.player.steamId}
			rows={rows}
			search={searchPlayer}
		/>
	);
}
