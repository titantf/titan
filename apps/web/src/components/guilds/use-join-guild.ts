"use client";

import type { GuildJoinResult } from "@hype/contracts/guilds";

import { joinedText } from "@/components/guilds-hq/join/join-state";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { useGuildAction } from "./use-guild-action";

/**
 * Join a guild, accept its invite or ask to join: the server decides which by
 * the guild's join mode now, so the toast and `onJoined` follow its answer.
 */
export function useJoinGuild(tag: string, onJoined?: () => void) {
	return useGuildAction(async () => {
		const { status } = await api.post<GuildJoinResult>(
			`/api/guilds/${encodeURIComponent(tag)}/join`
		);
		toast.success(joinedText(status, tag));
		if (status === "joined") {
			onJoined?.();
		}
	});
}
