"use client";

// Settings > Privacy > Activity feed (#755): a switch for each kind of post
// the feed writes about the player (@hype/contracts/feed-settings).
import {
	PlayerSettingRow,
	SaveNote,
} from "@/components/core/player-setting-rows";
import {
	SettingsCard,
	SettingsSkeleton,
} from "@/components/core/setting-controls";
import {
	usePlayerSettings,
	useSavePlayerSettings,
} from "@/components/core/use-player-settings";
import { QueryError } from "@/components/site/query-state";
import { patchOf, sentenceLabel, settingsIn } from "@/lib/player-settings";

const FEED_SETTINGS = settingsIn("feed");
const FEED_KEYS = FEED_SETTINGS.map(({ key }) => key);

export function FeedCard() {
	const { data, error, isPending, refetch } = usePlayerSettings({
		onFocus: true,
	});
	const save = useSavePlayerSettings();
	if (isPending) {
		return <SettingsSkeleton rows={4} />;
	}
	if (!data) {
		return (
			<QueryError
				error={error}
				onRetry={refetch}
				title="Couldn't load your activity feed settings"
			/>
		);
	}
	return (
		<SettingsCard
			action={<SaveNote keys={FEED_KEYS} />}
			description="What the activity feed may post about you. Turning one off also removes the posts already there. A private profile posts none of these."
			id="feed"
			title="Activity feed"
		>
			{FEED_SETTINGS.map((setting) => (
				<PlayerSettingRow
					key={setting.key}
					label={sentenceLabel(setting.label)}
					onChange={(value, onSaved) =>
						save.mutate(patchOf(setting.key, value), { onSuccess: onSaved })
					}
					setting={setting}
					value={data.values[setting.key]}
				/>
			))}
		</SettingsCard>
	);
}
