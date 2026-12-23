"use client";

import { DropdownMenuItem } from "@hype/ui/components/dropdown-menu";
import { UsersIcon } from "lucide-react";

import { useMyParty, useSendPartyInvite } from "./use-party-invite";

/**
 * "Invite to party" in a player's menu: only while the viewer has a party on
 * the board, and not on their own name.
 */
export function PartyInviteMenuItem({ steamId }: { steamId: string }) {
	const party = useMyParty();
	const invite = useSendPartyInvite();
	if (!party || party.leader.steamId === steamId) {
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
