"use client";

import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Spinner } from "@hype/ui/components/spinner";
import { useQuery } from "@tanstack/react-query";
import { XIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { StillBadges } from "@/components/badges/badge-trigger";
import { OnlineDot } from "@/components/core/presence-dot";
import { PlayerPicture } from "@/components/player/player-picture";
import { ReadFlairName } from "@/components/player/read-flair-name";
import { PlayerBadges } from "@/components/player/row-badges";
import { api } from "@/lib/api-client";

export interface Recipient {
	avatar: string;
	/** Online, and AFK in the game now (#200). */
	away?: boolean;
	id: string;
	name: string;
	/** On the site in the last 10 minutes or in game now (#1056). */
	online?: boolean;
	/** Why they are suggested ("Friends", "Traded with you"), or null. */
	reason?: string | null;
	steamId: string;
}

/*
 * Zero width stretched to full: a long row scrolls inside the list instead
 * of widening the dialog past its edges (#839).
 */
/**
 * The room on top is for a hat or a flame on the first player's picture. In a
 * phone's drawer the drawer scrolls, so the list there has its full height.
 */
const LIST_CLASS =
	"max-h-48 w-0 min-w-full overflow-y-auto rounded-lg border pt-2 max-md:in-data-[slot=dialog-content]:max-h-none";

/**
 * Gift recipient search (3+ characters, like the legacy dropdown); before
 * that, friends and recently active players to pick from.
 */
export function RecipientPicker({
	value,
	onChange,
	placeholder = "Search players by name or Steam ID…",
}: {
	value: Recipient | null;
	onChange: (recipient: Recipient | null) => void;
	placeholder?: string;
}) {
	const [query, setQuery] = useState("");
	const [debounced, setDebounced] = useState("");
	useEffect(() => {
		const t = setTimeout(() => setDebounced(query.trim()), 300);
		return () => clearTimeout(t);
	}, [query]);

	// Under 3 characters the server suggests friends and recent players.
	const term = debounced.length >= 3 ? debounced : "";
	const { data, isFetching } = useQuery({
		enabled: !value,
		queryFn: () =>
			api.get<{ items: Recipient[] }>("/api/commerce/recipients", {
				q: term,
			}),
		queryKey: ["commerce", "recipients", term],
		staleTime: 30_000,
	});
	const pick = (r: Recipient) => {
		onChange(r);
		setQuery("");
	};

	if (value) {
		return (
			<div className="flex items-center gap-2 rounded-lg border px-2 py-1.5">
				<PlayerPicture className="size-6" player={value} />
				<span className="flex min-w-0 flex-1 items-center gap-2">
					<ReadFlairName className="truncate text-sm" steamId={value.steamId}>
						{value.name}
					</ReadFlairName>
					<PlayerBadges steamId={value.steamId} />
				</span>
				<Button
					aria-label="Clear recipient"
					onClick={() => onChange(null)}
					size="icon-xs"
					variant="ghost"
				>
					<XIcon />
				</Button>
			</div>
		);
	}

	return (
		<div className="space-y-1.5">
			<div className="relative">
				<Input
					aria-label="Recipient"
					onChange={(e) => setQuery(e.target.value)}
					placeholder={placeholder}
					value={query}
				/>
				{isFetching ? (
					<Spinner className="absolute top-2 right-2 size-4" />
				) : null}
			</div>
			{term && data ? (
				<div className={LIST_CLASS}>
					{data.items.length === 0 ? (
						<p className="p-2 text-muted-foreground text-xs">
							No players found.
						</p>
					) : (
						data.items.map((r) => (
							<RecipientRow key={r.id} onPick={pick} recipient={r} />
						))
					)}
				</div>
			) : (
				<>
					<p className="text-muted-foreground text-xs">
						Type at least 3 characters to search everyone.
					</p>
					{!term && data && data.items.length > 0 ? (
						<div className={LIST_CLASS}>
							<p className="px-2 pt-1.5 font-medium text-muted-foreground text-xs">
								Friends and recently active
							</p>
							{data.items.map((r) => (
								<RecipientRow key={r.id} onPick={pick} recipient={r} />
							))}
						</div>
					) : null}
				</>
			)}
		</div>
	);
}

function RecipientRow({
	recipient: r,
	onPick,
}: {
	recipient: Recipient;
	onPick: (recipient: Recipient) => void;
}) {
	return (
		<button
			className="flex w-full items-center gap-2 px-2 py-1.5 text-left text-sm hover:bg-muted"
			onClick={() => onPick(r)}
			type="button"
		>
			<PlayerPicture className="size-6" player={r} />
			{/*
			 * Zero base width: a long name truncates instead of widening the dialog.
			 * The note has its own line, as in the guild invite: beside the badges it
			 * squeezed the name away and ran over them (#1056).
			 */}
			<span className="flex w-0 min-w-0 flex-1 flex-col">
				<span className="flex min-w-0 items-center gap-2">
					<ReadFlairName className="truncate" steamId={r.steamId}>
						{r.name}
					</ReadFlairName>
					<StillBadges>
						<PlayerBadges steamId={r.steamId} />
					</StillBadges>
					{r.online ? <OnlineDot away={r.away} /> : null}
				</span>
				{/* Why they are suggested ("Traded with you", #1056), else their SteamID. */}
				<span className="truncate text-muted-foreground text-xs tabular-nums">
					{r.reason || r.steamId}
				</span>
			</span>
		</button>
	);
}
