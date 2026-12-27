"use client";

import dynamic from "next/dynamic";
import { type ReactNode, useState } from "react";

import { useFollowingIds } from "@/components/home-widgets/widgets/friends";
import {
	myselfIn,
	squadOf,
	stageLine,
} from "@/components/servers/party/party-model";
import { useParty } from "@/components/servers/party/use-party";
import type { Row } from "../browser-model";
import { findSelf, flankSlots } from "../lobby/lobby-model";
import type { SquadParty } from "../lobby/squad-flanks";
import type { LivePlayer, ServerView } from "../types";

/* Players without a party never load these. */
const PartyPanel = dynamic(() =>
	import("./party-panel").then((m) => m.PartyPanel)
);
const PartyInviteDialog = dynamic(
	() =>
		import("@/components/servers/party/party-invite").then(
			(m) => m.PartyInviteDialog
		),
	{ ssr: false }
);

/** The viewer's party and their invites, under the stage; nothing without. */
export function YourParty() {
	const { data } = useParty();
	return data && (data.party || data.invites.length > 0) ? (
		<PartyPanel invites={data.invites} party={data.party} />
	) : null;
}

interface Stage {
	/** The window behind an open place. */
	dialog: ReactNode;
	/** Set while the places beside you are your party's. */
	party: SquadParty | undefined;
	slots: readonly (LivePlayer | null)[];
}

/**
 * Who stands beside you on the stage: your party (#2202), else the people on
 * the stage's server, yours first.
 */
export function useStageSquad(
	row: Row | null,
	servers: readonly ServerView[],
	steamId: string | null
): Stage {
	const following = useFollowingIds(steamId);
	const party = useParty().data?.party ?? null;
	const [inviting, setInviting] = useState(false);
	if (!party) {
		return {
			dialog: null,
			party: undefined,
			slots: flankSlots(row?.server ?? null, steamId, following.data),
		};
	}
	return {
		dialog: inviting ? (
			<PartyInviteDialog onOpenChange={setInviting} open party={party} />
		) : null,
		party: {
			lineOf: (id) => {
				const member = myselfIn(party, id);
				return member ? stageLine(member) : "";
			},
			onInvite: () => setInviting(true),
		},
		slots: squadOf(
			party,
			steamId,
			(id) => findSelf(servers, id)?.player ?? null
		),
	};
}
