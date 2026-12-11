"use client";

import {
	DropdownMenuItem,
	DropdownMenuSeparator,
} from "@hype/ui/components/dropdown-menu";
import { Settings2Icon, VolumeXIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { useMuteBot } from "./news-data";
import { useNewsLinks } from "./news-links";
import type { NewsBotSummary } from "./types";

/**
 * What a news post adds to the post menu, for a signed-in player: mute this
 * one bot, or go to the setting that hides all news.
 */
export function NewsMenuItems({ bot }: { bot: NewsBotSummary }) {
	const links = useNewsLinks();
	const mute = useMuteBot();
	return (
		<>
			<DropdownMenuSeparator />
			<DropdownMenuItem
				disabled={mute.isPending}
				onClick={() => mute.mutate({ bot, muted: true })}
			>
				<VolumeXIcon />
				<span className="truncate">Mute {bot.name}</span>
			</DropdownMenuItem>
			<DropdownMenuItem render={<Link href={links.settings as Route} />}>
				<Settings2Icon /> News settings
			</DropdownMenuItem>
		</>
	);
}
