"use client";

import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { ChevronDownIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { countLabel } from "@/lib/format";
import { usePings } from "@/lib/ping/use-pings";

import {
	type Filters,
	kindsPresent,
	NO_FILTERS,
	pingTargets,
	type Row,
	SORTS,
	type SortKey,
	toRows,
	visibleRows,
	withoutKind,
} from "./browser-model";
import { BrowserToolbar } from "./browser-toolbar";
import { ServerListHeader, ServerRow } from "./server-row";
import { isOnline, seated } from "./server-status";
import type { ServerView } from "./types";

const SORT_KEY = "hype:servers:sort";

type Picked = Omit<Filters, "region" | "place">;

/** The list's filters; the order a player chose last is kept on this device. */
function useListFilters() {
	const [picked, setPicked] = useState<Picked>(NO_FILTERS);
	useEffect(() => {
		try {
			const saved = window.localStorage.getItem(SORT_KEY);
			if (SORTS.some((s) => s.key === saved)) {
				setPicked((f) => ({ ...f, sort: saved as SortKey }));
			}
		} catch {
			// storage is off: the default order stays
		}
	}, []);
	const change = (patch: Partial<Filters>) => {
		setPicked((f) => ({ ...f, ...patch }));
		if (patch.sort) {
			try {
				window.localStorage.setItem(SORT_KEY, patch.sort);
			} catch {
				// storage is off: the order still applies to this visit
			}
		}
	};
	const clear = () => setPicked((f) => ({ ...NO_FILTERS, sort: f.sort }));
	const filtered =
		picked.query !== "" ||
		picked.kind !== "" ||
		picked.hasPlayers ||
		picked.hasRoom;
	return { change, clear, filtered, picked };
}

/** Why the list is empty: no servers at all, all down, or the filters. */
function emptyTitle(total: number, filtered: boolean): string {
	if (total === 0) {
		return "No servers listed yet";
	}
	return filtered ? "No server matches" : "No server is up";
}

function emptyNote(total: number, filtered: boolean): string {
	if (total === 0) {
		return "Titan's game servers show here as soon as they are listed.";
	}
	return filtered
		? "Nothing up fits these filters right now. Clear them to see every server."
		: "Every server is down right now. The ones below come back after a restart.";
}

function ServerList({
	rows,
	onPick,
	thumbnails,
}: {
	rows: readonly Row[];
	onPick?: (row: Row) => void;
	thumbnails?: ReadonlyMap<string, string>;
}) {
	return (
		<div className="overflow-hidden rounded-2xl bg-card">
			<ServerListHeader />
			<ul className="space-y-0.5 p-1">
				{rows.map((row) => (
					<ServerRow
						key={row.server.serverId}
						onPick={onPick}
						row={row}
						thumbnails={thumbnails}
					/>
				))}
			</ul>
		</div>
	);
}

/**
 * "All servers": the dense list for players who know what they want, with
 * search, kind tabs, two switches and the order (browser-model.ts). The rows
 * come already narrowed to the picked place. A name puts that server on the
 * lobby stage. Offline servers fold away at the bottom.
 */
export function DenseList({
	rows,
	onPick,
	thumbnails,
}: {
	rows: readonly Row[];
	onPick: (row: Row) => void;
	/** Staff map thumbnails by map, for each row's cover. */
	thumbnails?: ReadonlyMap<string, string>;
}) {
	const { change, clear, filtered, picked } = useListFilters();
	const filters: Filters = { ...picked, place: "", region: "" };
	const list = visibleRows(rows, filters);
	const shown = list.filter(isOnline);
	const offline = list.filter((row) => !isOnline(row));
	const online = withoutKind(rows, filters).filter(isOnline);
	const playing = shown.reduce((n, row) => n + seated(row), 0);
	return (
		<div className="space-y-3">
			<BrowserToolbar
				filters={filters}
				kinds={kindsPresent(online)}
				onChange={change}
				total={online.length}
			/>
			<p
				aria-live="polite"
				className="flex flex-wrap items-center gap-x-3 text-muted-foreground text-sm"
				role="status"
			>
				{countLabel(shown.length, "server")}, {playing} playing
				{filtered ? (
					<button
						className="text-xs underline underline-offset-4 hover:text-foreground"
						onClick={clear}
						type="button"
					>
						Clear filters
					</button>
				) : null}
			</p>
			{shown.length > 0 ? (
				<ServerList onPick={onPick} rows={shown} thumbnails={thumbnails} />
			) : (
				<Empty className="rounded-2xl bg-card">
					<EmptyHeader>
						<EmptyTitle>{emptyTitle(rows.length, filtered)}</EmptyTitle>
						<EmptyDescription>
							{emptyNote(rows.length, filtered)}
						</EmptyDescription>
					</EmptyHeader>
					{filtered ? (
						<Button onClick={clear} size="sm" variant="outline">
							Clear filters
						</Button>
					) : null}
				</Empty>
			)}
			{offline.length > 0 ? (
				<details className="group motion-details rounded-2xl bg-card">
					<summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-muted-foreground text-sm [&::-webkit-details-marker]:hidden">
						<ChevronDownIcon className="motion-chevron size-4" />
						{countLabel(offline.length, "server")} down
					</summary>
					<ul className="space-y-0.5 p-1 pt-0">
						{offline.map((row) => (
							<ServerRow
								key={row.server.serverId}
								onPick={onPick}
								row={row}
								thumbnails={thumbnails}
							/>
						))}
					</ul>
				</details>
			) : null}
		</div>
	);
}

/** A plain list of given servers with the player's ping (the map page). */
export function ServerTable({ servers }: { servers: ServerView[] }) {
	const targets = useMemo(() => pingTargets(servers), [servers]);
	const { readings } = usePings(targets);
	const rows = useMemo(
		() => visibleRows(toRows(servers, readings), NO_FILTERS),
		[servers, readings]
	);
	return <ServerList rows={rows} />;
}
