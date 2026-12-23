"use client";

import type { ReactNode } from "react";

import type { FlairContext } from "@/components/flair/flair-model";
import { PlayerAvatar } from "@/components/flair/player-avatar";
import { usePlayerLevel } from "./player-levels";

/**
 * PlayerAvatar for a row whose data came without the player's flair (#1604):
 * it is read by `steamId` together with the levels of the page
 * (player-levels.ts), never in a request of its own. Until then the avatar is
 * plain; the pieces are absolute, so nothing moves when they come.
 */
export function ReadFlairAvatar({
	children,
	context,
	steamId,
}: {
	children: ReactNode;
	context?: FlairContext;
	steamId: string;
}) {
	const read = usePlayerLevel(steamId);
	return (
		<PlayerAvatar context={context} flair={read?.flair} steamId={steamId}>
			{children}
		</PlayerAvatar>
	);
}
