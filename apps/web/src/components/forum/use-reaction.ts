"use client";

import type { OwnReaction } from "@hype/contracts/reaction-state";
import type { QueryKey } from "@tanstack/react-query";
import { useInvalidateMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { type InstantView, useInstantSave } from "@/lib/instant-save";
import { toast } from "@/lib/toast";
import { rewardMessage, type ToggleReactionResponse } from "./types";

/** Saves the viewer's reaction on a thread or a reply, shown on the tap. */
export function useReaction<Reaction extends OwnReaction>({
	address,
	onSaved,
	...saving
}: {
	/** What takes it: the thread, or one of its replies. */
	address: (reaction: Reaction) => string;
	onSaved?: (result: ToggleReactionResponse, reaction: Reaction) => void;
	refresh: () => void;
	scope: QueryKey;
	views: readonly InstantView<Reaction, ToggleReactionResponse>[];
}) {
	const invalidateMe = useInvalidateMe();
	return useInstantSave<Reaction, ToggleReactionResponse>({
		...saving,
		failed: ({ reacted }) =>
			reacted ? "Reaction was not added" : "Reaction was not removed",
		onSaved: (result, reaction) => {
			const reward = rewardMessage(result.reward);
			if (reward) {
				toast.success(reward);
				invalidateMe();
			}
			onSaved?.(result, reaction);
		},
		save: (reaction) =>
			api.put<ToggleReactionResponse>(`${address(reaction)}/reactions`, {
				emoteId: reaction.emote.id,
				reacted: reaction.reacted,
			}),
	});
}
