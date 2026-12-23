"use client";

import type {
	GuildInviteCandidate,
	GuildInviteSearch,
} from "@hype/contracts/guild-social";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@hype/ui/components/dialog";
import { Field, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Skeleton } from "@hype/ui/components/skeleton";
import {
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
} from "@hype/ui/components/tabs";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { PlayerFace } from "@/components/guilds-hq/parts";
import { PlayerLevel } from "@/components/player/player-level";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { api, errorMessage } from "@/lib/api-client";

import { InviteLinks } from "./invite-links";
import { useSendInvite } from "./use-send-invite";

/** Same shortest name search as the API. */
const MIN_QUERY = 3;

const STATUS_TEXT = { in_guild: "In a guild", invited: "Invited" } as const;

function CandidateRow({
	player,
	tag,
}: {
	player: GuildInviteCandidate;
	tag: string;
}) {
	const invite = useSendInvite(tag);
	return (
		<li className="flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-tint">
			<PlayerFace className="size-8" player={player} />
			<span className="flex min-w-0 flex-1 flex-col">
				<span className="flex min-w-0 items-center gap-1.5">
					<span className="truncate font-medium text-sm">{player.name}</span>
					<PlayerLevel steamId={player.steamId} />
					{player.online ? (
						<span
							aria-label="Online now"
							className="size-2 shrink-0 rounded-full bg-emerald-500"
							role="img"
							title="Online now"
						/>
					) : null}
				</span>
				{player.reason ? (
					<span className="truncate text-muted-foreground text-xs">
						{player.reason}
					</span>
				) : null}
			</span>
			{player.status === "free" ? (
				<Button
					aria-label={`Invite ${player.name}`}
					disabled={invite.isPending}
					onClick={() => invite.mutate(player)}
					size="sm"
					variant="secondary"
				>
					Invite
				</Button>
			) : (
				<span className="text-muted-foreground text-xs">
					{STATUS_TEXT[player.status]}
				</span>
			)}
		</li>
	);
}

/** The line shown instead of a list. */
function emptyText(q: string): string {
	if (!q) {
		return "No one to suggest yet. Search for a player above.";
	}
	return q.length < MIN_QUERY
		? `Type at least ${MIN_QUERY} letters.`
		: "No player found.";
}

function PlayerSearch({ tag }: { tag: string }) {
	const [text, setText] = useState("");
	const q = useDebouncedValue(text.trim(), 300);
	const found = useQuery({
		placeholderData: keepPreviousData,
		queryFn: () =>
			api.get<GuildInviteSearch>(
				`/api/guilds/${encodeURIComponent(tag)}/invite-search`,
				{ q: q || undefined }
			),
		queryKey: ["guilds", tag, "invite-search", q],
	});
	const items = found.data?.items ?? [];
	return (
		<div className="space-y-3">
			<Field>
				<FieldLabel htmlFor="guild-invite-search">Name or SteamID</FieldLabel>
				<Input
					autoComplete="off"
					id="guild-invite-search"
					maxLength={64}
					onChange={(e) => setText(e.target.value)}
					placeholder="Search players"
					type="search"
					value={text}
				/>
			</Field>
			{found.data?.source === "suggested" && items.length > 0 ? (
				<p className="px-2 font-medium text-muted-foreground text-xs">
					Recent and online
				</p>
			) : null}
			{found.isPending ? (
				<div className="space-y-2">
					<Skeleton className="h-11 w-full rounded-lg" />
					<Skeleton className="h-11 w-full rounded-lg" />
					<Skeleton className="h-11 w-full rounded-lg" />
				</div>
			) : null}
			{found.isError ? (
				<p className="px-2 text-muted-foreground text-sm">
					{errorMessage(found.error, "The search did not work. Try again.")}
				</p>
			) : null}
			{found.isSuccess && items.length === 0 ? (
				<p className="px-2 text-muted-foreground text-sm">{emptyText(q)}</p>
			) : null}
			{items.length > 0 ? (
				// Positioned, so the rows' screen reader text scrolls with the list
				// instead of stretching the dialog.
				<ul className="relative max-h-72 space-y-0.5 overflow-y-auto">
					{items.map((player) => (
						<CandidateRow key={player.userId} player={player} tag={tag} />
					))}
				</ul>
			) : null}
		</div>
	);
}

/** Officer or owner: invite one player, or make a link anyone can join with. */
export function InviteDialog({ tag }: { tag: string }) {
	return (
		<Dialog>
			<DialogTrigger render={<Button size="sm" variant="outline" />}>
				Invite
			</DialogTrigger>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>Invite players to [{tag}]</DialogTitle>
				</DialogHeader>
				<Tabs className="gap-4" defaultValue="players">
					<TabsList className="w-full">
						<TabsTrigger value="players">Players</TabsTrigger>
						<TabsTrigger value="links">Invite links</TabsTrigger>
					</TabsList>
					<TabsContent value="players">
						<PlayerSearch tag={tag} />
					</TabsContent>
					<TabsContent value="links">
						<InviteLinks tag={tag} />
					</TabsContent>
				</Tabs>
			</DialogContent>
		</Dialog>
	);
}
