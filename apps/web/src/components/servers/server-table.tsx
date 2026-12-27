"use client";

// The rows alone, apart from dense-list.tsx: a map or mission page shows a few
// servers and needs none of the list's search, filters and order.

import { useMemo } from "react";

import { useLauncherPings } from "@/lib/launcher-pings";
import { usePings } from "@/lib/ping/use-pings";

import {
	NO_FILTERS,
	pingOutage,
	pingTargets,
	type Row,
	toRows,
	visibleRows,
} from "./browser-model";
import { PingOutageNote } from "./ping-meter";
import { ServerListHeader, ServerRow } from "./server-row";
import type { ServerView } from "./types";
import type { ListFavorites } from "./use-favorites";

/** The list's card: the column names and one row per server. */
export function ServerList({
	rows,
	onPick,
	thumbnails,
	favorites,
}: {
	rows: readonly Row[];
	onPick?: (row: Row) => void;
	thumbnails?: ReadonlyMap<string, string>;
	favorites?: ListFavorites;
}) {
	const outage = pingOutage(rows);
	return (
		<div className="@container overflow-hidden rounded-2xl bg-card">
			{outage ? <PingOutageNote kind={outage} /> : null}
			<ServerListHeader />
			<ul className="space-y-0.5 p-1">
				{rows.map((row) => (
					<ServerRow
						favorites={favorites}
						key={row.server.serverId}
						onPick={onPick}
						quietPing={outage !== null}
						row={row}
						thumbnails={thumbnails}
					/>
				))}
			</ul>
		</div>
	);
}

/** A plain list of given servers with the player's ping (the map page). */
export function ServerTable({ servers }: { servers: ServerView[] }) {
	const targets = useMemo(() => pingTargets(servers), [servers]);
	const { readings } = usePings(targets);
	const launcher = useLauncherPings();
	const rows = useMemo(
		() => visibleRows(toRows(servers, readings, launcher), NO_FILTERS),
		[servers, readings, launcher]
	);
	return <ServerList rows={rows} />;
}
