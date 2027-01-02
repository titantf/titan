"use client";

import { useEffect, useRef } from "react";

import { TripResultHost } from "@/components/pets/expeditions/trip-result-host";
import { ChallengeBar } from "@/components/servers/challenge-now/challenge-bar";
import { PartyBar } from "@/components/servers/party/party-bar";
import { QueueBar } from "@/components/servers/queue/queue-bar";
import { checkAfterCount, listenForMentions } from "@/lib/audio/mention-sound";

import { FoundItemsWatcher } from "./found-items";
import { useNoticeToasts } from "./system-notice";

/** The sound of a mention (#2013), when the unread count or the live hint tells of one. */
function useMentionSound(unread: number) {
	const seen = useRef(unread);
	useEffect(listenForMentions, []);
	useEffect(() => {
		if (unread > seen.current) {
			checkAfterCount();
		}
		seen.current = unread;
	}, [unread]);
}

/**
 * Corner notices for notifications that arrive while the site is open, the
 * sound of a mention, the item-found window, what pets brought home and the bars of the server queue,
 * "Challenge now" and the player's party (#2202, loaded by notify-layer.tsx for a signed-in viewer).
 */
export function SignedInNotices({ unread }: { unread: number }) {
	useNoticeToasts(unread);
	useMentionSound(unread);
	return (
		<>
			<FoundItemsWatcher unread={unread} />
			<QueueBar />
			<ChallengeBar />
			<PartyBar unread={unread} />
			<TripResultHost />
		</>
	);
}
