"use client";

// The Follow button of a profile header, or Unblock in its place when the
// viewer blocked this player (#216): a blocked player cannot be followed
// until they are unblocked.
import { Button } from "@hype/ui/components/button";
import { CircleSlashIcon } from "lucide-react";

import { FollowButton } from "@/components/social/follow-button";

import { useBlockStatus, useSetBlock } from "./block-queries";

/** Unblock this player: in the header and in place of their posts. */
export function UnblockButton({
	name,
	steamId,
}: {
	name: string;
	steamId: string;
}) {
	const setBlock = useSetBlock(steamId, name);
	return (
		<Button
			aria-label={`Unblock ${name}`}
			className="min-w-24"
			disabled={setBlock.isPending}
			onClick={() => setBlock.mutate(false)}
			size="sm"
			title={`You blocked ${name}`}
			variant="outline"
		>
			<CircleSlashIcon />
			Unblock
		</Button>
	);
}

export function ProfileFollow({
	name,
	steamId,
}: {
	name: string;
	steamId: string;
}) {
	const status = useBlockStatus(steamId);
	return status.data?.blocked ? (
		<UnblockButton name={name} steamId={steamId} />
	) : (
		<FollowButton prompt steamId={steamId} />
	);
}
