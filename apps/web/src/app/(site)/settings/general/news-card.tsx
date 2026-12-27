"use client";

import {
	NEWS_PATH,
	NEWS_SECTIONS,
	type News,
	type NewsShown,
} from "@hype/contracts/whats-new";
import { NEWS_LABEL } from "@hype/contracts/whats-new-labels";
import { Switch } from "@hype/ui/components/switch";

import { SettingRow, SettingsCard } from "@/components/core/setting-controls";
import { useNews } from "@/hooks/use-news";
import { useT } from "@/i18n/provider";
import { api } from "@/lib/api-client";
import { instantView, useInstantSave } from "@/lib/instant-save";
import { NEWS_KEY } from "@/lib/live/query-keys";

const VIEWS = [
	instantView<News, NewsShown, News>({
		queryKey: NEWS_KEY,
		saved: (_news, _change, next) => next,
		show: (news, { section, shown }) => {
			const others = news.off.filter((one) => one !== section);
			return { ...news, off: shown ? others : [...others, section] };
		},
	}),
];

/**
 * Settings → General → What's new (#1559): which parts of the site show the
 * number of new things on their row of the menu, on every device.
 */
export function NewsCard() {
	const t = useT();
	const news = useNews();
	const save = useInstantSave<NewsShown, News>({
		failed: ({ section }) =>
			t("{title} was not changed", { title: t(NEWS_LABEL[section].title) }),
		// The answer holds everything the change touched.
		refresh: () => undefined,
		save: (change) => api.put<News>(`${NEWS_PATH}/shown`, change),
		scope: NEWS_KEY,
		views: VIEWS,
	});
	if (!news) {
		return null;
	}
	return (
		<SettingsCard
			description={t(
				"The menu shows how many things are new since you last looked, and a ! when something is ready to claim. Pick which parts count."
			)}
			id="whats-new"
			title={t("What's new")}
		>
			{NEWS_SECTIONS.map((section) => {
				const title = t(NEWS_LABEL[section].title);
				return (
					<SettingRow
						description={t(NEWS_LABEL[section].description)}
						// Not `setting-new-votes`: that is a row of the notifications.
						id={`setting-counts-${section}`}
						inline
						key={section}
						label={title}
					>
						<Switch
							aria-label={title}
							checked={!news.off.includes(section)}
							onCheckedChange={(next) => save.mutate({ section, shown: next })}
						/>
					</SettingRow>
				);
			})}
		</SettingsCard>
	);
}
