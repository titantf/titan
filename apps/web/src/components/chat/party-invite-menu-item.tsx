"use client";

import { DropdownMenuItem } from "@hype/ui/components/dropdown-menu";
import { UsersIcon } from "lucide-react";

import {
	useCanInvite,
	useInviteToParty,
} from "@/components/servers/party/use-party";

/**
 * "Invite to party" in a player's menu (#2202): without a party of your own it
 * starts one. Not on your own name, nor on who is in it.
 */
export function PartyInviteMenuItem({ steamId }: { steamId: string }) {
	const can = useCanInvite(steamId);
	const invite = useInviteToParty();
	if (!can) {
		return null;
	}
	return (
		<DropdownMenuItem
			disabled={invite.isPending}
			onClick={() => invite.mutate({ steamId })}
		>
			<UsersIcon /> Invite to party
		</DropdownMenuItem>
	);
}
