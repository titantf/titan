"use client";

import type { LfgParty } from "@hype/contracts/chat";
import { UserPlusIcon } from "lucide-react";

import { useMe } from "@/hooks/use-me";

import { PartyInviteDialog } from "./party-invite-dialog";

/**
 * The button of a party on the board: join it (add its leader on Steam), or
 * on the viewer's own party, invite players to it.
 */
export function PartyJoin({ party }: { party: LfgParty }) {
	const { data: me } = useMe();
	if (me?.profile?.steamId === party.leader.steamId) {
		return <PartyInviteDialog party={party} />;
	}
	return (
		<a
			aria-label={`Join ${party.title}: add ${party.leader.name} as a friend on Steam`}
			className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-foreground/8 px-2.5 font-medium text-xs hover:bg-foreground/14"
			href={`steam://friends/add/${party.leader.steamId}`}
		>
			<UserPlusIcon aria-hidden="true" className="size-3.5" />
			Join
		</a>
	);
}
