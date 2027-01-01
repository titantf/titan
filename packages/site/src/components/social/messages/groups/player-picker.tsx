"use client";

// Picks players for a group (#1964): the viewer's friends, or anyone by name.
import { Button } from "@hype/ui/components/button";
import { Checkbox } from "@hype/ui/components/checkbox";
import { XIcon } from "lucide-react";
import { useId, useState } from "react";

import { SearchPill } from "@/components/chat/search-pill";
import {
	type MentionCandidate,
	useMentionSearch,
} from "@/components/core/mention-picker/use-mention-search";
import { PlayerName } from "@/components/flair/player-name";
import { PlayerPicture } from "@/components/player/player-picture";
import { PlayerBadges } from "@/components/player/row-badges";
import { QueryError, SkeletonList } from "@/components/site/query-state";
import { useViewerSteamId } from "@/components/social/follow-queries";

import { useFriendList } from "../../friend-queries";
import { PeopleList } from "../../people-list";

/** What a row needs; a friend and a search hit both have it. */
export type PickablePlayer = Pick<
	MentionCandidate,
	"avatar" | "flair" | "name" | "nameColor" | "steamId" | "tags"
>;

interface RowsProps {
	/** Already in the group, or asked: not offered again. */
	exclude: ReadonlySet<string>;
	/** No more fit. */
	full: boolean;
	onToggle: (player: PickablePlayer) => void;
	picked: ReadonlySet<string>;
}

function PickRow({
	full,
	onToggle,
	picked,
	player,
}: Omit<RowsProps, "exclude" | "picked"> & {
	picked: boolean;
	player: PickablePlayer;
}) {
	const id = useId();
	return (
		<li>
			<label
				className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-tint has-disabled:cursor-not-allowed"
				htmlFor={id}
			>
				<Checkbox
					checked={picked}
					disabled={full && !picked}
					id={id}
					onCheckedChange={() => onToggle(player)}
				/>
				<PlayerPicture className="size-8 shrink-0" player={player} />
				<span className="min-w-0 truncate font-medium text-sm">
					<PlayerName
						flair={player.flair}
						nameColor={player.nameColor}
						steamId={player.steamId}
						tags={player.tags}
					>
						{player.name}
					</PlayerName>
				</span>
				<PlayerBadges steamId={player.steamId} />
			</label>
		</li>
	);
}

const LINE = "px-2 py-4 text-center text-muted-foreground text-sm";

const NO_FRIENDS = {
	text: "Search for a player by name instead.",
	title: "No friends yet",
};
const NONE_LEFT = {
	text: "All of them are in the group already or have an invite. Search for a player by name instead.",
	title: "No friends left to add",
};

/** The viewer's friends, without who is in the group already or asked. */
export function FriendRows({
	exclude,
	picked,
	steamId,
	...row
}: RowsProps & { steamId: string }) {
	const friends = useFriendList(steamId);
	const read = friends.data?.pages;
	// Left out here and not at the row, so a list without rows is empty.
	const pages = read?.map(({ items }) => ({
		items: items.filter(({ player }) => !exclude.has(player.steamId)),
	}));
	const some = read?.some(({ items }) => items.length > 0);
	return (
		<PeopleList
			empty={some ? NONE_LEFT : NO_FRIENDS}
			list={{ ...friends, data: pages && { pages } }}
		>
			{({ player }) => (
				<PickRow
					{...row}
					key={player.steamId}
					picked={picked.has(player.steamId)}
					player={player}
				/>
			)}
		</PeopleList>
	);
}

/** The players found by name. */
export function FoundRows({
	exclude,
	picked,
	query,
	...row
}: RowsProps & { query: string }) {
	const { error, players, retry, state } = useMentionSearch(query);
	if (state === "searching") {
		return (
			<div className="space-y-2">
				<SkeletonList className="h-10 rounded-lg" count={3} />
			</div>
		);
	}
	if (state === "error") {
		return (
			<QueryError
				error={error}
				onRetry={retry}
				title="Couldn't search for players"
			/>
		);
	}
	const shown = players.filter(({ steamId }) => !exclude.has(steamId));
	if (shown.length === 0) {
		return (
			<p className={LINE}>
				{players.length > 0
					? "Everyone found is in the group already or has an invite."
					: "No player with that name."}
			</p>
		);
	}
	return (
		<ul className="space-y-1">
			{shown.map((player) => (
				<PickRow
					{...row}
					key={player.steamId}
					picked={picked.has(player.steamId)}
					player={player}
				/>
			))}
		</ul>
	);
}

export function PlayerPicker({
	exclude,
	max,
	onChange,
	picked,
}: {
	/** SteamID64s that are not offered. */
	exclude: ReadonlySet<string>;
	/** How many can be picked. */
	max: number;
	onChange: (players: PickablePlayer[]) => void;
	picked: readonly PickablePlayer[];
}) {
	const viewer = useViewerSteamId();
	const [search, setSearch] = useState("");
	const query = search.trim();
	const ids = new Set(picked.map(({ steamId }) => steamId));
	const without = (steamId: string) =>
		picked.filter((player) => player.steamId !== steamId);
	const rows: RowsProps = {
		exclude: viewer ? new Set([...exclude, viewer]) : exclude,
		full: picked.length >= max,
		onToggle: (player) =>
			onChange(
				ids.has(player.steamId) ? without(player.steamId) : [...picked, player]
			),
		picked: ids,
	};
	return (
		<div className="space-y-3">
			{picked.length > 0 ? (
				<ul aria-label="Picked players" className="flex flex-wrap gap-1.5">
					{picked.map(({ name, steamId }) => (
						<li key={steamId}>
							<Button
								aria-label={`Remove ${name}`}
								className="max-w-44 rounded-full"
								onClick={() => onChange(without(steamId))}
								size="xs"
								type="button"
								variant="secondary"
							>
								<span className="truncate">{name}</span>
								<XIcon />
							</Button>
						</li>
					))}
				</ul>
			) : null}
			<SearchPill
				label="Search for a player"
				onChange={setSearch}
				value={search}
			/>
			<p className="text-muted-foreground text-xs" role="status">
				{picked.length} of {max} picked
			</p>
			<section
				aria-label={query ? "Players found" : "Your friends"}
				// The room on top is for a hat or a flame on the first player's picture.
				// On a phone the drawer scrolls, not a list inside it.
				className="max-h-[36dvh] min-h-32 overflow-y-auto overscroll-contain pt-3 max-md:max-h-none max-md:overflow-visible"
			>
				{query || !viewer ? (
					<FoundRows {...rows} query={query} />
				) : (
					<FriendRows {...rows} steamId={viewer} />
				)}
			</section>
		</div>
	);
}
