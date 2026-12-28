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
import { sameServersNow, useLiveServers } from "./use-live-servers";

/** The list's card: the column names and one row per server. */
export function ServerList({
	rows,
	onPick,
	thumbnails,
	favorites,
	statusKnown,
}: {
	rows: readonly Row[];
	onPick?: (row: Row) => void;
	thumbnails?: ReadonlyMap<string, string>;
	favorites?: ListFavorites;
	/** The status check runs: a row without a state is down (server-row.tsx). */
	statusKnown?: boolean;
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
						statusKnown={statusKnown}
						thumbnails={thumbnails}
					/>
				))}
			</ul>
		</div>
	);
}

/**
 * A plain list of given servers with the player's ping (a map, a mission).
 * They came with the page: from then on each row follows the server list, as
 * on the Play page.
 */
export function ServerTable({ servers }: { servers: ServerView[] }) {
	const list = useLiveServers();
	const now = useMemo(
		() => (list ? sameServersNow(servers, list.servers) : servers),
		[servers, list]
	);
	const targets = useMemo(() => pingTargets(now), [now]);
	const { readings } = usePings(targets);
	const launcher = useLauncherPings();
	const rows = useMemo(
		() => visibleRows(toRows(now, readings, launcher), NO_FILTERS),
		[now, readings, launcher]
	);
	return (
		<ServerList
			rows={rows}
			statusKnown={list !== null && list.statusKnown !== false}
		/>
	);
}
