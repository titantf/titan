"use client";

import { Button } from "@hype/ui/components/button";
import { Switch } from "@hype/ui/components/switch";
import type { Route } from "next";
import Link from "next/link";

import { QueryView } from "@/components/site/query-state";
import { BotAvatar } from "./bot-mark";
import { useHideAllNews, useMuteBot, useNewsPrefs } from "./news-data";
import { useNewsLinks } from "./news-links";
import type { NewsBotSummary, NewsPrefs } from "./types";

/** Layout only: two muted bots, for the skeleton. Never shown. */
const SAMPLE_PREFS: NewsPrefs = {
	hideAll: false,
	muted: [
		{
			id: "sample-bot-sample-status",
			name: "Server status",
			picture: null,
			slug: "sample-status",
		},
		{
			id: "sample-bot-sample-maps",
			name: "Map makers",
			picture: null,
			slug: "sample-maps",
		},
	],
};

/**
 * The player's news choices: a switch that hides every news post, and the
 * bots muted one by one, each with Unmute. Both save on change.
 */
export function NewsSettingsRows({
	onHideAllChange,
	onUnmute,
	pending = false,
	prefs,
}: {
	onHideAllChange: (hideAll: boolean) => void;
	onUnmute: (bot: NewsBotSummary) => void;
	pending?: boolean;
	prefs: NewsPrefs;
}) {
	const links = useNewsLinks();
	return (
		<div className="divide-y">
			<div className="flex items-center justify-between gap-4 py-3">
				<div className="min-w-0 space-y-0.5">
					<p className="font-medium text-sm">Show news posts</p>
					<p className="text-muted-foreground text-xs">
						{prefs.hideAll
							? "Hidden. No news post shows in your feed, from any bot."
							: "Turn this off to hide every news post from your feed."}
					</p>
				</div>
				<Switch
					aria-label="Show news posts"
					checked={!prefs.hideAll}
					disabled={pending}
					onCheckedChange={(show) => onHideAllChange(!show)}
				/>
			</div>
			<div className="py-3">
				<h3 className="font-medium text-sm">Muted bots</h3>
				{prefs.muted.length === 0 ? (
					<p className="mt-0.5 text-muted-foreground text-xs">
						None. To mute one bot, open the menu on one of its posts and pick
						Mute.
					</p>
				) : (
					<ul className="mt-2 space-y-1.5">
						{prefs.muted.map((bot) => (
							<li
								className="flex items-center gap-2.5 rounded-xl bg-tint py-1.5 pr-1.5 pl-2.5"
								key={bot.id}
							>
								<BotAvatar bot={bot} size="sm" />
								<Link
									className="min-w-0 flex-1 truncate font-medium text-sm hover:underline"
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
		</div>
	);
}

/** The news settings: loads the choices, saves on change. */
export function NewsSettings({
	onLists,
}: {
	/** Reloads the feed and the bot pages itself (`useListsAfterClose`). */
	onLists?: () => void;
}) {
	const prefs = useNewsPrefs();
	const hideAll = useHideAllNews(onLists);
	const mute = useMuteBot(onLists);
	return (
		<QueryView
			data={prefs.data}
			error={prefs.data ? null : prefs.error}
			errorTitle="Couldn't load your news settings"
			label="Loading your news settings"
			loading={prefs.isPending}
			onRetry={() => prefs.refetch()}
			sample={SAMPLE_PREFS}
		>
			{(shown) => (
				<NewsSettingsRows
					onHideAllChange={(next) => hideAll.mutate(next)}
					onUnmute={(bot) => mute.mutate({ bot, muted: false })}
					pending={hideAll.isPending || mute.isPending}
					prefs={shown}
				/>
			)}
		</QueryView>
	);
}
