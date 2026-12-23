"use client";

import { Settings2Icon, VolumeXIcon } from "lucide-react";

import type { MenuAction } from "@/components/core/action-menu";
import { useMuteBot } from "./news-data";
import type { NewsBotSummary } from "./types";

/**
 * What a news post adds to the post menu, for a signed-in player: mute this
 * one bot, or open the settings that hide all news. None without a bot.
 */
export function useNewsMenuActions(
	bot: NewsBotSummary | null,
	onSettings: () => void
): MenuAction[] {
	const mute = useMuteBot();
	if (!bot) {
		return [];
	}
	return [
		{
			disabled: mute.isPending,
			icon: <VolumeXIcon />,
			id: "mute",
			label: `Mute ${bot.name}`,
			onSelect: () => mute.mutate({ bot, muted: true }),
			section: true,
		},
		{
			icon: <Settings2Icon />,
			id: "news-settings",
			label: "News settings",
			onSelect: onSettings,
		},
	];
}
