"use client";

import { CommandGroup, CommandItem } from "@hype/ui/components/command";
import type { Route } from "next";

import {
	RecentPlayerBody,
	useRecentPlayers,
} from "@/components/core/recent-players";

/** Rows in the empty palette: a glance, not a list. */
const RECENT_LIMIT = 5;

/** The empty ⌘K palette, signed in (#1056): the viewer's recent players. */
export function CommandRecentPlayers({
	onPick,
}: {
	onPick: (href: Route) => void;
}) {
	const players = useRecentPlayers(RECENT_LIMIT);
	if (players.length === 0) {
		return null;
	}
	return (
		<CommandGroup heading="Recent players">
			{players.map((p) => (
				<CommandItem
					key={p.steamId}
					keywords={[p.name, p.username ?? ""]}
					onSelect={() => onPick(`/u/${p.steamId}` as Route)}
					value={`recent ${p.steamId}`}
				>
					<RecentPlayerBody player={p} />
				</CommandItem>
			))}
		</CommandGroup>
	);
}
