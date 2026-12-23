"use client";

import type { LfgParty } from "@hype/contracts/chat";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@hype/ui/components/dialog";
import { UserPlusIcon } from "lucide-react";
import { useState } from "react";

import { RecipientPicker } from "@/components/commerce/recipient-picker";
import type { Recipient } from "@/components/commerce/types";

import { useSendPartyInvite } from "./use-party-invite";

/**
 * The Invite button on the viewer's own party: pick a player (friends and
 * recent players first) and send. A dialog, on phones a bottom drawer. It
 * stays open, so a leader can invite several players in a row.
 */
export function PartyInviteDialog({ party }: { party: LfgParty }) {
	const [player, setPlayer] = useState<Recipient | null>(null);
	const invite = useSendPartyInvite(() => setPlayer(null));
	return (
		<Dialog>
			<DialogTrigger
				render={
					<Button
						aria-label={`Invite a player to ${party.title}`}
						size="sm"
						variant="secondary"
					/>
				}
			>
				<UserPlusIcon /> Invite
			</DialogTrigger>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>Invite to {party.title}</DialogTitle>
				</DialogHeader>
				<RecipientPicker onChange={setPlayer} value={player} />
				<DialogFooter>
					<Button
						disabled={!player || invite.isPending}
						onClick={() => {
							if (player) {
								invite.mutate({ name: player.name, steamId: player.steamId });
							}
						}}
					>
						Send invite
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
