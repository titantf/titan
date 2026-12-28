"use client";

import type { HistoryPlayer } from "@hype/contracts/item-history";
import { HistoryPlayerChip } from "@/components/items/history/history-parts";
import { avatarUrl } from "./user-chip";

/** A player of a lottery round; a private one has no name, picture or link. */
export function RoundPlayer({ player }: { player: HistoryPlayer }) {
	return (
		<HistoryPlayerChip
			player={{ ...player, avatar: avatarUrl(player.avatar) ?? player.avatar }}
		/>
	);
}
