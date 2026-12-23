"use client";

// What a blocked player's profile shows in place of their posts, replies and
// forum threads (#1313): that you blocked them, and Unblock.
import { CircleSlashIcon } from "lucide-react";

import { UnblockButton } from "./profile-follow";

export function ProfileBlocked({
	name,
	steamId,
}: {
	name: string;
	steamId: string;
}) {
	return (
		<div className="flex flex-col items-center gap-2 rounded-2xl bg-card px-6 py-14 text-center">
			<CircleSlashIcon className="size-8 text-muted-foreground" />
			<p className="font-medium">You blocked {name}.</p>
			<p className="mb-2 max-w-sm text-muted-foreground text-sm">
				Their posts, replies and forum threads are hidden. Unblock them to see
				these again.
			</p>
			<UnblockButton name={name} steamId={steamId} />
		</div>
	);
}
