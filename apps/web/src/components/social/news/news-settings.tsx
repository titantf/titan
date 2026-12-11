"use client";

import { QueryView } from "@/components/site/query-state";

import { SAMPLE_NEWS_PREFS } from "./bot-samples";
import { useHideAllNews, useMuteBot, useNewsPrefs } from "./news-data";
import { NewsSettingsCard } from "./news-settings-card";

/** The news card of the settings page: loads the choices, saves on change. */
export function NewsSettings() {
	const prefs = useNewsPrefs();
	const hideAll = useHideAllNews();
	const mute = useMuteBot();
	return (
		<QueryView
			data={prefs.data}
			error={prefs.data ? null : prefs.error}
			errorTitle="Couldn't load your news settings"
			label="Loading your news settings"
			loading={prefs.isPending}
			onRetry={() => prefs.refetch()}
			sample={SAMPLE_NEWS_PREFS}
		>
			{(shown) => (
				<NewsSettingsCard
					onHideAllChange={(next) => hideAll.mutate(next)}
					onUnmute={(bot) => mute.mutate({ bot, muted: false })}
					pending={hideAll.isPending || mute.isPending}
					prefs={shown}
				/>
			)}
		</QueryView>
	);
}
