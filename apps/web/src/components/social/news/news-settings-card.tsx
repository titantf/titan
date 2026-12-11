"use client";

import { Button } from "@hype/ui/components/button";
import { Switch } from "@hype/ui/components/switch";
import type { Route } from "next";
import Link from "next/link";

import { SettingRow, SettingsCard } from "@/components/core/setting-controls";

import { BotAvatar } from "./bot-mark";
import { useNewsLinks } from "./news-links";
import type { NewsBotSummary, NewsPrefs } from "./types";

/**
 * The player's news choices as one settings card: a switch that hides every
 * news post, and the bots muted one by one, each with Unmute. Both save on
 * change, like the other switches on the settings pages.
 */
export function NewsSettingsCard({
	prefs,
	pending = false,
	onHideAllChange,
	onUnmute,
}: {
	prefs: NewsPrefs;
	pending?: boolean;
	onHideAllChange: (hideAll: boolean) => void;
	onUnmute: (bot: NewsBotSummary) => void;
}) {
	const links = useNewsLinks();
	return (
		<SettingsCard
			description="News bots post headlines from outside sites to the Activity feed. They are marked News bot."
			id="news"
			title="News in the feed"
		>
			<SettingRow
				description={
					prefs.hideAll
						? "Hidden. No news post shows in your feed, from any bot."
						: "Turn this off to hide every news post from your feed."
				}
				label="Show news posts"
			>
				<Switch
					aria-label="Show news posts"
					checked={!prefs.hideAll}
					disabled={pending}
					onCheckedChange={(show) => onHideAllChange(!show)}
				/>
			</SettingRow>
			<div className="py-3">
				<h3 className="text-sm font-medium">Muted bots</h3>
				{prefs.muted.length === 0 ? (
					<p className="text-muted-foreground mt-0.5 text-xs">
						None. To mute one bot, open the menu on one of its posts and pick
						Mute.
					</p>
				) : (
					<ul className="mt-2 space-y-1.5">
						{prefs.muted.map((bot) => (
							<li
								className="bg-tint flex items-center gap-2.5 rounded-xl py-1.5 pr-1.5 pl-2.5"
								key={bot.id}
							>
								<BotAvatar bot={bot} size="sm" />
								<Link
									className="min-w-0 flex-1 truncate text-sm font-medium hover:underline"
									href={links.bot(bot.slug) as Route}
								>
									{bot.name}
								</Link>
								<Button
									aria-label={`Unmute ${bot.name}`}
									disabled={pending}
									onClick={() => onUnmute(bot)}
									size="sm"
									variant="outline"
								>
									Unmute
								</Button>
							</li>
						))}
					</ul>
				)}
			</div>
		</SettingsCard>
	);
}
