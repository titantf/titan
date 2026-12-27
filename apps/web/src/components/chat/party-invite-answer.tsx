"use client";

import type { CoreNotification } from "@hype/contracts/core";
import { PARTY_INVITE_TYPE } from "@hype/contracts/party-limits";

import { JoinPartyButton } from "@/components/servers/party/join-party-button";
import { useParty } from "@/components/servers/party/use-party";

type InviteNotice = Pick<CoreNotification, "partyId" | "type">;

/** The party behind an invite's notification, else null. */
export const invitedTo = ({ partyId, type }: InviteNotice): string | null =>
	type === PARTY_INVITE_TYPE ? (partyId ?? null) : null;

function Answer({ id, onAnswered }: { id: string; onAnswered: () => void }) {
	const { data } = useParty();
	// Answered, ended or over: the row is plain history.
	if (!data?.invites.some((invite) => invite.id === id)) {
		return null;
	}
	return (
		// Above the row's own full-size link.
		<div className="pointer-events-auto relative z-10 mt-2 flex w-fit">
			<JoinPartyButton id={id} onJoined={onAnswered} size="sm" />
		</div>
	);
}

/**
 * Join right on a party invite's notification (#2202), while the invite is
 * open. Nothing for any other notification.
 */
export function PartyInviteAnswer({
	notice,
	onAnswered,
}: {
	notice: InviteNotice;
	onAnswered: () => void;
}) {
	const id = invitedTo(notice);
	return id ? <Answer id={id} onAnswered={onAnswered} /> : null;
}
