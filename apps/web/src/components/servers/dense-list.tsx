"use client";

import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { ListReset } from "@hype/ui/components/list-reset";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useListMemory } from "@hype/ui/hooks/use-list-memory";
import { keepFocusNear } from "@hype/ui/lib/focus-near";
import { ChevronDownIcon } from "lucide-react";
import { useSearchParams } from "next/navigation";

import { useKeptText } from "@/components/site/use-kept-text";
import { countLabel } from "@/lib/format";

import {
	type Filters,
	favoriteRows,
	kindsPresent,
	NO_FILTERS,
	type Row,
	visibleRows,
	withoutKind,
} from "./browser-model";
import { BrowserToolbar } from "./browser-toolbar";
import { withoutFavoritesParam } from "./favorites-model";
import { emptyCopy } from "./list-empty";
import type { NoServer } from "./lobby/lobby-model";
import { SERVER_LIST } from "./server-list-memory";
import { ServerRow } from "./server-row";
import { isOnline, seated } from "./server-status";
import { ServerList } from "./server-table";
import type { ListFavorites } from "./use-favorites";

const NO_IDS: ReadonlySet<string> = new Set();

/** Takes the Favourites filter of a link out of the address once it is off. */
function dropFavoritesLink() {
	const next = withoutFavoritesParam(window.location.href);
	const now = `${window.location.pathname}${window.location.search}${window.location.hash}`;
	if (next !== now) {
		window.history.replaceState(null, "", next);
	}
}

/**
 * The list's filters and order, kept on this device for the next visit
 * (#1623); the search text only for Back and a reload. The Favourites filter counts only signed
 * in, so a signed-out player has nothing to reset because of it.
 */
function useListFilters(signedIn: boolean) {
	const memory = useListMemory(SERVER_LIST, useSearchParams());
	const [query, setQuery] = useKeptText("servers");
	const { kind, players, room, sort } = memory.values;
	const picked: Filters = {
		favorites: memory.values.favourites && signedIn,
		hasPlayers: players,
		hasRoom: room,
		kind,
		place: "",
		query,
		region: "",
		sort,
	};
	const change = (patch: Partial<Filters>) => {
		if (patch.query !== undefined) {
			setQuery(patch.query);
		}
		const next = {
			...(patch.favorites === undefined
				? null
				: { favourites: patch.favorites }),
			...(patch.hasPlayers === undefined
				? null
				: { players: patch.hasPlayers }),
			...(patch.hasRoom === undefined ? null : { room: patch.hasRoom }),
			...(patch.kind === undefined ? null : { kind: patch.kind }),
			...(patch.sort === undefined ? null : { sort: patch.sort }),
		};
		if (Object.keys(next).length > 0) {
			memory.set(next);
		}
		if (patch.favorites === false) {
			dropFavoritesLink();
		}
	};
	const reset = () => {
		setQuery("");
		memory.reset();
		dropFavoritesLink();
	};
	/** A filter other than Favourites is on. */
	const narrowed = query !== "" || kind !== "" || players || room;
	return {
		change,
		changed: narrowed || picked.favorites || sort !== NO_FILTERS.sort,
		narrowed,
		pending: memory.pending,
		picked,
		reset,
	};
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
				<Button
					onClick={(event) => {
						keepFocusNear(event);
						onClear();
					}}
					size="sm"
					variant="outline"
				>
					Clear filters
				</Button>
			) : null}
			{copy.action === "all" ? (
				<Button
					onClick={(event) => {
						keepFocusNear(event);
						onShowAll();
					}}
					size="sm"
					variant="outline"
				>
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
	const signedIn = favorites?.signedIn === true;
	const {
		change,
		changed,
		narrowed,
		pending,
		picked: filters,
		reset,
	} = useListFilters(signedIn);
	const ids = signedIn && favorites ? favorites.ids : NO_IDS;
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
	return (
		<div className="space-y-3" {...pending}>
			<BrowserToolbar
				favorites={favoriteCount}
				filters={filters}
				kinds={kindsPresent(online, filters.kind)}
				onChange={change}
				total={online.length}
			/>
			<div className="flex min-h-8 flex-wrap items-center gap-x-2">
				<p
					aria-live="polite"
					className="text-muted-foreground text-sm"
					role="status"
				>
					{countLabel(shown.length, "server")}, {playing} playing
				</p>
				<ListReset changed={changed} onReset={reset} />
			</div>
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
					onClear={reset}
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
								statusKnown={none.statusKnown}
								thumbnails={thumbnails}
							/>
						))}
					</ul>
				</details>
			) : null}
		</div>
	);
}
