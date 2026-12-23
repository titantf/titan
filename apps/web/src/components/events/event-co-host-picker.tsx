"use client";

// Finds a player to host an event with (#1148). It asks the search every player
// may use (the staff player picker asks a staff-only one), so with nothing
// typed it offers the people they played or talked with lately.
import { Input } from "@hype/ui/components/input";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";

import { PickerShell } from "@/components/admin/pickers/picker-shell";
import type { MentionCandidate } from "@/components/core/mention-picker/use-mention-search";
import { PlayerName } from "@/components/flair/player-name";
import { PlayerLevel } from "@/components/player/player-level";
import { PlayerPicture } from "@/components/player/player-picture";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { api } from "@/lib/api-client";

import { LoadFailed, Note } from "./event-contract-lists";
import type { PublicProfile } from "./types";

/** A hit of /api/core/search/users, which also has the user's id. */
type PlayerHit = MentionCandidate & { userId: string };

const RESULTS = 8;

const toProfile = (hit: PlayerHit): PublicProfile => ({
	avatar: hit.avatar ?? "",
	flair: hit.flair,
	level: hit.level,
	name: hit.name,
	nameColor: hit.nameColor ?? "",
	rebirths: hit.rebirths,
	steamId: hit.steamId,
	tags: hit.tags,
	userId: hit.userId,
});

function PlayerRow({
	hit,
	onPick,
}: {
	hit: PlayerHit;
	onPick: (player: PublicProfile) => void;
}) {
	return (
		<button
			className="flex w-full items-center gap-2.5 rounded-lg p-2 text-left outline-none hover:bg-tint focus-visible:bg-tint focus-visible:ring-2 focus-visible:ring-ring"
			onClick={() => onPick(toProfile(hit))}
			type="button"
		>
			<PlayerPicture player={hit} />
			<span className="flex min-w-0 flex-1 flex-col">
				<span className="flex min-w-0 items-center gap-1.5">
					<PlayerName
						className="min-w-0 truncate font-medium text-sm"
						flair={hit.flair}
						nameColor={hit.nameColor}
						steamId={hit.steamId}
						tags={hit.tags}
					>
						{hit.name}
					</PlayerName>
					<PlayerLevel
						level={hit.level ?? null}
						rebirths={hit.rebirths ?? null}
						steamId={hit.steamId}
					/>
					{hit.online ? (
						<span
							aria-label="Online now"
							className="size-2 shrink-0 rounded-full bg-emerald-500"
							role="img"
							title="Online now"
						/>
					) : null}
				</span>
				{hit.reason ? (
					<span className="truncate text-muted-foreground text-xs">
						{hit.reason}
					</span>
				) : null}
			</span>
		</button>
	);
}

function PlayerSearch({
	onPick,
	taken,
}: {
	onPick: (player: PublicProfile) => void;
	taken: string[];
}) {
	const [text, setText] = useState("");
	const q = useDebouncedValue(text.trim(), 300);
	const { data, isError, refetch } = useQuery({
		// The last list stays up while the next one loads: no flicker.
		placeholderData: keepPreviousData,
		queryFn: ({ signal }) =>
			api.get<{ items: PlayerHit[] }>(
				"/api/core/search/users",
				{ limit: RESULTS, q },
				{ signal }
			),
		queryKey: ["events", "co-host-search", q],
		staleTime: 60_000,
	});
	const hits = (data?.items ?? []).filter((p) => !taken.includes(p.userId));
	let results: ReactNode;
	if (isError) {
		results = <LoadFailed onRetry={() => refetch()} />;
	} else if (hits.length > 0) {
		results = (
			<ul>
				{hits.map((hit) => (
					<li key={hit.userId}>
						<PlayerRow hit={hit} onPick={onPick} />
					</li>
				))}
			</ul>
		);
	} else if (data) {
		results = (
			<Note>
				{q ? "No other player found." : "Type a name to find a player."}
			</Note>
		);
	} else {
		results = <Note>Loading players</Note>;
	}
	return (
		<div className="space-y-3">
			<Input
				aria-label="Player name"
				autoComplete="off"
				maxLength={64}
				onChange={(e) => setText(e.target.value)}
				placeholder="Player name"
				type="search"
				value={text}
			/>
			{results}
		</div>
	);
}

/** The dialog (a bottom sheet on a phone) to pick one co-host. */
export function CoHostPicker({
	onOpenChange,
	onPick,
	open,
	taken,
}: {
	onOpenChange: (open: boolean) => void;
	onPick: (player: PublicProfile) => void;
	open: boolean;
	/** User ids not to offer: the main host and who is on the list already. */
	taken: string[];
}) {
	return (
		<PickerShell
			description="They can edit the event with you."
			onOpenChange={onOpenChange}
			open={open}
			title="Add a co-host"
		>
			<PlayerSearch onPick={onPick} taken={taken} />
		</PickerShell>
	);
}
