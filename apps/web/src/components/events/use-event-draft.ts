"use client";

import { useState } from "react";

import type { PickedPlayer } from "@/components/admin/pickers/player-field";
import { useMe } from "@/hooks/use-me";
import { useKeptDraft } from "@/hooks/use-session-draft";
import { draftKey, draftVersion } from "@/lib/form-draft";

import type { CampaignDraft } from "./event-campaign-draft";
import type { EventFormValues, PublicProfile } from "./types";

/**
 * What the event form holds. A new event is also kept while the player gets
 * the gems it costs (#2057).
 */
export interface EventChoices {
	campaign: CampaignDraft | null;
	coHosts: PublicProfile[];
	hostPick: PickedPlayer | null;
	values: EventFormValues;
}

/**
 * Keeps an event being written until it is saved: a refresh, Back or a new
 * sign-in shows it again. The draft of an edit ends when the saved event is
 * another one than it started from. Returns `clear`.
 */
export function useEventDraft(
	eventId: string | undefined,
	choices: EventChoices,
	restore: (choices: EventChoices) => void
) {
	const { data: me } = useMe();
	const [version] = useState(() => draftVersion(choices.values));
	return useKeptDraft(
		draftKey(
			"event-draft",
			me?.user.id,
			eventId ? `${eventId}:${version}` : ""
		),
		choices,
		restore
	);
}
