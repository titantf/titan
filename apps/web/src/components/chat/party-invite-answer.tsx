"use client";

import type { NotificationActor } from "@hype/contracts/core";
import { Button } from "@hype/ui/components/button";
import { UserPlusIcon } from "lucide-react";

import { usePartyOf } from "./use-party-invite";

interface InviteNotice {
	actor?: NotificationActor | null;
	type: string;
}

/** The leader behind a party invite's notification, else null. */
export const inviteLeader = (notice: InviteNotice): string | null =>
	notice.type === "lfg.invite" ? (notice.actor?.steamId ?? null) : null;

function Answer({
	leader,
	name,
	onAnswered,
}: {
	leader: string;
	name: string;
	onAnswered: () => void;
}) {
	const { data: party } = usePartyOf(leader);
	// Off the board after 6 hours: the row is plain history.
	if (!party) {
		return null;
	}
	return (
		// Above the row's own full-size link.
		<div className="pointer-events-auto relative z-10 mt-2 flex w-fit">
			<Button
				nativeButton={false}
				onClick={onAnswered}
				render={
					<a
						aria-label={`Join ${party.title}: add ${name} as a friend on Steam`}
						href={`steam://friends/add/${leader}`}
					/>
				}
				size="sm"
			>
				<UserPlusIcon /> Join on Steam
			</Button>
		</div>
	);
}

/**
 * Join right on a party invite's notification, while that leader's party is
 * still open (a party is joined by adding its leader on Steam). Nothing for
 * any other notification.
 */
export function PartyInviteAnswer({
	notice,
	onAnswered,
}: {
	notice: InviteNotice;
	onAnswered: () => void;
}) {
	const leader = inviteLeader(notice);
	return leader ? (
		<Answer
			leader={leader}
			name={notice.actor?.name ?? "the leader"}
			onAnswered={onAnswered}
		/>
	) : null;
}
