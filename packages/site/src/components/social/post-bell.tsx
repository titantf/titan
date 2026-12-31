"use client";

// The bell beside Following on a profile (#5094).
import { Button } from "@hype/ui/components/button";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { useIsMutating } from "@tanstack/react-query";
import { BellIcon, BellRingIcon } from "lucide-react";

import { followKeys, useFollowLink, useViewerSteamId } from "./follow-queries";
import { useFriendStatus } from "./friend-queries";
import { useSetPostBell } from "./post-bell-queries";

/** Only for a player you follow: hear about their new posts, or stop. */
export function PostBellButton({
	name,
	steamId,
}: {
	name: string;
	steamId: string;
}) {
	const viewer = useViewerSteamId();
	const link = useFollowLink(steamId).data;
	const friend = useFriendStatus(steamId).data;
	const setBell = useSetPostBell(steamId, name);
	const saving = useIsMutating({ mutationKey: followKeys.set(steamId) }) > 0;
	if (!(viewer && link?.following)) {
		return null;
	}
	// A list the player was opened from does not know the bell; their friend
	// state does.
	const on = link.notifyPosts ?? friend?.notifyPosts;
	return (
		<Tooltip>
			<TooltipTrigger
				render={
					<Button
						aria-label={`Hear about new posts by ${name}`}
						aria-pressed={on ?? false}
						busy={setBell.isPending}
						// Held until its state is known and the follow is saved.
						disabled={on === undefined || (saving && !setBell.isPending)}
						onClick={() => setBell.mutate(!on)}
						size="icon-sm"
						variant={on ? "secondary" : "outline"}
					/>
				}
			>
				{on ? <BellRingIcon /> : <BellIcon />}
			</TooltipTrigger>
			<TooltipContent>
				{on ? "Stop hearing about new posts" : "Get notified of new posts"}
			</TooltipContent>
		</Tooltip>
	);
}
