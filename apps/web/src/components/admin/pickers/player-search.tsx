"use client";

import type { AdminUserPage, AdminUserRow } from "@hype/contracts/admin";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";

import { Person } from "@/components/admin/kit/person";
import { OnlineDot } from "@/components/core/presence-dot";
import { QueryView } from "@/components/site/query-state";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { api, errorMessage } from "@/lib/api-client";

import { readPlayerQuery } from "./player-query";

const samplePlayer = (n: number, name: string): AdminUserRow => ({
	avatar: "",
	banExpires: null,
	banned: false,
	createdAt: null,
	id: `sample-${n}`,
	joinedAt: null,
	lastSeenWebAt: null,
	name,
	plusLifetime: false,
	plusStaffPerk: false,
	plusUntil: null,
	role: "user",
	steamId: `7656119800000000${n}`,
	username: null,
});

/** Layout only, never shown: a few players found while the search runs. */
const SAMPLE_RESULTS: AdminUserPage = {
	items: [
		samplePlayer(1, "Heavy Weapons Guy"),
		samplePlayer(2, "Sniper Main"),
		samplePlayer(3, "Payload Pusher"),
		samplePlayer(4, "Medic Mains"),
	],
	limit: 10,
	page: 1,
	pages: 1,
	total: 4,
};

export interface PlayerRowRules {
	/** Why a player cannot be picked here (shown under the name), or null. */
	blockedReason?: (user: AdminUserRow) => string | null;
	/** Shown at the right end of a row (a role or Titan+ pill). */
	trailing?: (user: AdminUserRow) => ReactNode;
}

/** Under the name: an online dot and why they are suggested, else the SteamID. */
function RowNote({ user }: { user: AdminUserRow }) {
	return (
		<span className="flex min-w-0 items-center gap-1.5">
			{user.online ? <OnlineDot away={user.away} /> : null}
			<span className="truncate">{user.reason ?? user.steamId}</span>
		</span>
	);
}

/** One player to pick: a button with their face, name and a quiet line. */
export function PlayerRowButton({
	blocked,
	note,
	onPick,
	trailing,
	user,
}: {
	/** Why the player cannot be picked, shown under the name, or null. */
	blocked: string | null;
	note: ReactNode;
	onPick: () => void;
	trailing?: ReactNode;
	user: Pick<AdminUserRow, "avatar" | "name" | "steamId">;
}) {
	return (
		<button
			className="flex w-full items-center justify-between gap-3 rounded-lg p-2 text-left outline-none hover:bg-tint focus-visible:bg-tint focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-60"
			disabled={blocked !== null}
			onClick={onPick}
			type="button"
		>
			<Person
				avatar={user.avatar}
				name={user.name || "No name"}
				steamId={user.steamId}
				sub={blocked ?? note}
			/>
			{trailing}
		</button>
	);
}

function Results({
	q,
	onPick,
	blockedReason,
	trailing,
}: PlayerRowRules & { q: string; onPick: (user: AdminUserRow) => void }) {
	// Ranked for the staff member (#1056): recent contacts and online players
	// first; with nothing typed, those alone ("Recent").
	const { data, isPending, error, refetch } = useQuery({
		queryFn: () =>
			api.get<AdminUserPage>("/api/admin/users", { limit: 10, near: 1, q }),
		queryKey: ["admin", "users", "picker", q],
		staleTime: q ? 0 : 60_000,
	});
	const recent = q === "";
	if (recent && !data?.items.length) {
		// Nobody to suggest (or still loading): the box and its hint only.
		return null;
	}
	if (!(data || isPending)) {
		return (
			<div className="space-y-2 rounded-lg bg-tint p-3 text-sm">
				<p>{errorMessage(error, "The search did not work.")}</p>
				<Button onClick={() => refetch()} size="sm" variant="outline">
					Try again
				</Button>
			</div>
		);
	}
	return (
		<QueryView
			data={data}
			empty={
				<p className="rounded-lg bg-tint p-3 text-muted-foreground text-sm">
					No players found. Check the spelling, or paste the SteamID or Steam
					profile link.
				</p>
			}
			isEmpty={(page) => page.items.length === 0}
			label="Searching"
			loading={isPending}
			sample={SAMPLE_RESULTS}
		>
			{(page) => (
				<div className="space-y-1">
					{recent ? (
						<p className="px-2 font-medium text-muted-foreground text-xs">
							Recent
						</p>
					) : null}
					<ul className="max-h-80 space-y-1 overflow-y-auto">
						{page.items.map((u) => (
							<li key={u.id}>
								<PlayerRowButton
									blocked={blockedReason?.(u) ?? null}
									note={<RowNote user={u} />}
									onPick={() => onPick(u)}
									trailing={trailing?.(u)}
									user={u}
								/>
							</li>
						))}
					</ul>
				</div>
			)}
		</QueryView>
	);
}

/**
 * The one staff player search: a name, a SteamID in any format or a Steam
 * profile link, with a line that says what it looks for. Used by every
 * staff picker (team members, grants, item and chemistry gifts).
 */
export function PlayerSearch({
	onPick,
	blockedReason,
	initial = "",
	trailing,
}: PlayerRowRules & {
	/** Already typed when it opens. */
	initial?: string;
	onPick: (user: AdminUserRow) => void;
}) {
	const [text, setText] = useState(initial);
	const q = useDebouncedValue(text.trim(), 300);
	const read = readPlayerQuery(q);
	const typed = readPlayerQuery(text);
	return (
		<div className="space-y-3">
			<div className="space-y-1">
				<Input
					aria-describedby="player-search-hint"
					aria-label="Find a player by name, SteamID or Steam profile link"
					autoFocus
					onChange={(e) => setText(e.target.value)}
					placeholder="Name, SteamID or steamcommunity.com link"
					type="search"
					value={text}
				/>
				<p
					className="min-h-4 text-muted-foreground text-xs"
					id="player-search-hint"
				>
					{typed?.hint ??
						(text.trim()
							? "Only steamcommunity.com links work"
							: "STEAM_0:1:123, [U:1:246], 7656… or a profile link all work")}
				</p>
			</div>
			{read?.searchable || !text.trim() ? (
				<Results
					blockedReason={blockedReason}
					onPick={(user) => {
						setText("");
						onPick(user);
					}}
					q={q}
					trailing={trailing}
				/>
			) : null}
		</div>
	);
}
