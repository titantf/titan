"use client";

import {
	NEWS_LABEL,
	NEWS_PATH,
	NEWS_SECTIONS,
	type News,
	type NewsShown,
} from "@hype/contracts/whats-new";
import { Switch } from "@hype/ui/components/switch";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { SettingRow, SettingsCard } from "@/components/core/setting-controls";
import { errorMessage } from "@/components/core/use-settings";
import { useNews } from "@/hooks/use-news";
import { api } from "@/lib/api-client";
import { NEWS_KEY } from "@/lib/live/query-keys";
import { toast } from "@/lib/toast";

/**
 * Settings → General → What's new (#1559): which parts of the site show the
 * number of new things on their row of the menu, on every device.
 */
export function NewsCard() {
	const queryClient = useQueryClient();
	const news = useNews();
	const save = useMutation({
		mutationFn: (change: NewsShown) =>
			api.put<News>(`${NEWS_PATH}/shown`, change),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: (next) => queryClient.setQueryData(NEWS_KEY, next),
	});
	if (!news) {
		return null;
	}
	const pending = save.isPending ? save.variables : undefined;
	return (
		<SettingsCard
			description="The menu shows how many things are new since you last looked, and a ! when something is ready to claim. Pick which parts count."
			id="whats-new"
			title="What's new"
		>
			{NEWS_SECTIONS.map((section) => {
				const { description, title } = NEWS_LABEL[section];
				const shown =
					pending?.section === section
						? pending.shown
						: !news.off.includes(section);
				return (
					<SettingRow
						description={description}
						id={`setting-new-${section}`}
						key={section}
						label={title}
					>
						<Switch
							aria-label={title}
							checked={shown}
							disabled={save.isPending}
							onCheckedChange={(next) => save.mutate({ section, shown: next })}
						/>
					</SettingRow>
				);
			})}
		</SettingsCard>
	);
}
