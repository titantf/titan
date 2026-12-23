"use client";

import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Skeleton } from "@hype/ui/components/skeleton";
import { ChevronDownIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { countLabel } from "@/lib/format";
import { useLauncherPings } from "@/lib/launcher-pings";
import { usePings } from "@/lib/ping/use-pings";

import {
	type Filters,
	favoriteRows,
	kindsPresent,
	NO_FILTERS,
	pingOutage,
	pingTargets,
	type Row,
	SORTS,
	type SortKey,
	toRows,
	visibleRows,
	withoutKind,
} from "./browser-model";
import { BrowserToolbar } from "./browser-toolbar";
import { favoritesInSearch, withFavoritesParam } from "./favorites-model";
import { emptyCopy } from "./list-empty";
import type { NoServer } from "./lobby/lobby-model";
import { PingOutageNote } from "./ping-meter";
import { ServerListHeader, ServerRow } from "./server-row";
import { isOnline, seated } from "./server-status";
import type { ServerView } from "./types";
import type { ListFavorites } from "./use-favorites";

const SORT_KEY = "hype:servers:sort";

const NO_IDS: ReadonlySet<string> = new Set();

type Picked = Omit<Filters, "region" | "place">;

/** The Favourites filter in the address bar, so a reload or a link keeps it. */
function rememberFavorites(on: boolean) {
	const next = withFavoritesParam(window.location.href, on);
	const now = `${window.location.pathname}${window.location.search}${window.location.hash}`;
	if (next !== now) {
		window.history.replaceState(null, "", next);
	}
}

/**
 * The list's filters; the order a player chose last is kept on this device,
 * the Favourites filter in the address (`?favourites=1`).
 */
function useListFilters() {
	const [picked, setPicked] = useState<Picked>(NO_FILTERS);
	useEffect(() => {
		let sort: SortKey | null = null;
		try {
			const saved = window.localStorage.getItem(SORT_KEY);
			if (SORTS.some((s) => s.key === saved)) {
				sort = saved as SortKey;
			}
		} catch {
			// storage is off: the default order stays
		}
		const favorites = favoritesInSearch(window.location.search);
		setPicked((f) => ({ ...f, favorites, sort: sort ?? f.sort }));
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
		if (patch.favorites !== undefined) {
			rememberFavorites(patch.favorites);
		}
	};
	const clear = () => {
		setPicked((f) => ({ ...NO_FILTERS, sort: f.sort }));
		rememberFavorites(false);
	};
	/** A filter other than Favourites is on. */
	const narrowed =
		picked.query !== "" ||
		picked.kind !== "" ||
		picked.hasPlayers ||
		picked.hasRoom;
	return { change, clear, narrowed, picked };
}

function ServerList({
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

/** Nothing to list: why, and the one way out. */
function EmptyList({
	none,
	rows,
	narrowed,
	favorites,
	onClear,
	onShowAll,
}: {
	none: NoServer;
	rows: readonly Row[];
	narrowed: boolean;
	/** The player's favourites while the Favourites filter is on. */
	favorites: ReadonlySet<string> | null;
	onClear: () => void;
	onShowAll: () => void;
}) {
	const copy = emptyCopy({
		favorites: favorites
			? {
					here: rows.filter((row) => favorites.has(row.server.serverId)).length,
					saved: favorites.size,
				}
			: null,
		filtered: narrowed,
		none,
		total: rows.length,
	});
	return (
		<Empty className="rounded-2xl bg-card">
			<EmptyHeader>
				<EmptyTitle>{copy.title}</EmptyTitle>
				<EmptyDescription>{copy.note}</EmptyDescription>
			</EmptyHeader>
			{copy.action === "clear" ? (
				<Button onClick={onClear} size="sm" variant="outline">
					Clear filters
				</Button>
			) : null}
			{copy.action === "all" ? (
				<Button onClick={onShowAll} size="sm" variant="outline">
					Show all servers
				</Button>
			) : null}
		</Empty>
	);
}

/** The Favourites filter while the account's list is on its way or failed. */
function FavoritesWaiting({ favorites }: { favorites: ListFavorites }) {
	if (favorites.status !== "error") {
		return <Skeleton className="h-60 w-full rounded-2xl" />;
	}
	return (
		<Empty className="rounded-2xl bg-card">
			<EmptyHeader>
				<EmptyTitle>Your favourites did not load</EmptyTitle>
				<EmptyDescription>
					The list of your favourite servers is not answering right now.
				</EmptyDescription>
			</EmptyHeader>
			<Button onClick={favorites.retry} size="sm" variant="outline">
				Try again
			</Button>
		</Empty>
	);
}

/**
 * "All servers": the dense list for players who know what they want, with
 * search, kind tabs, two switches and the order (browser-model.ts). The rows
 * come already narrowed to the picked place. A name puts that server on the
 * lobby stage. Offline servers fold away at the bottom. With `favorites`
 * every row has a star, the player's favourites come first and, signed in,
 * the Favourites filter shows only them.
 */
export function DenseList({
	none,
	rows,
	onPick,
	thumbnails,
	favorites,
}: {
	/** What to say when nothing is up (lobby-model `noServer`). */
	none: NoServer;
	rows: readonly Row[];
	onPick: (row: Row) => void;
	/** Staff map thumbnails by map, for each row's cover. */
	thumbnails?: ReadonlyMap<string, string>;
	/** The page's one read of the account's favourites (server-lobby.tsx). */
	favorites?: ListFavorites;
}) {
	const { change, clear, narrowed, picked } = useListFilters();
	const signedIn = favorites?.signedIn === true;
	const ids = signedIn && favorites ? favorites.ids : NO_IDS;
	const filters: Filters = {
		...picked,
		favorites: picked.favorites && signedIn,
		place: "",
		region: "",
	};
	const list = visibleRows(rows, filters, ids);
	const shown = list.filter(isOnline);
	const offline = list.filter((row) => !isOnline(row));
	const online = withoutKind(rows, { ...filters, favorites: false }).filter(
		isOnline
	);
	const favoriteCount = signedIn
		? favoriteRows(rows, filters, ids).filter(isOnline).length
		: null;
	const playing = shown.reduce((n, row) => n + seated(row), 0);
	const waiting =
		filters.favorites && favorites && favorites.status !== "success"
			? favorites
			: null;
	const filtered = narrowed || filters.favorites;
	return (
		<div className="space-y-3">
			<BrowserToolbar
				favorites={favoriteCount}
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
			{waiting ? <FavoritesWaiting favorites={waiting} /> : null}
			{!waiting && shown.length > 0 ? (
				<ServerList
					favorites={favorites}
					onPick={onPick}
					rows={shown}
					thumbnails={thumbnails}
				/>
			) : null}
			{!waiting && shown.length === 0 ? (
				<EmptyList
					favorites={filters.favorites ? ids : null}
					narrowed={narrowed}
					none={none}
					onClear={clear}
					onShowAll={() => change({ favorites: false })}
					rows={rows}
				/>
			) : null}
			{!waiting && offline.length > 0 ? (
				<details className="group motion-details @container rounded-2xl bg-card">
					<summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-muted-foreground text-sm [&::-webkit-details-marker]:hidden">
						<ChevronDownIcon className="motion-chevron size-4" />
						{countLabel(offline.length, "server")}
						{none.statusKnown ? " down" : ", status unknown"}
					</summary>
					<ul className="space-y-0.5 p-1 pt-0">
						{offline.map((row) => (
							<ServerRow
								favorites={favorites}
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
	const launcher = useLauncherPings();
	const rows = useMemo(
		() => visibleRows(toRows(servers, readings, launcher), NO_FILTERS),
		[servers, readings, launcher]
	);
	return <ServerList rows={rows} />;
}
