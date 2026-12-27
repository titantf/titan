"use client";

// One setting of the shared list outside the settings pages, where the player
// needs it: who can send trade offers (#1738), in Settings > Privacy > Trading
// and after a Steam trade URL was saved for the first time; chests and Pet Eggs
// that open by themselves (#2281), above the chests and the eggs.
import type { PlayerSettingKey } from "@hype/contracts/player-settings";
import { Skeleton } from "@hype/ui/components/skeleton";

import { useT } from "@/i18n/provider";
import { patchOf, settingOf } from "@/lib/player-settings";

import { PlayerSettingRow } from "./player-setting-rows";
import { SettingRow } from "./setting-controls";
import {
	usePlayerSettings,
	useSavePlayerSettings,
} from "./use-player-settings";

export function SettingChoice({
	name,
}: {
	name: Extract<
		PlayerSettingKey,
		"autoHatchEggs" | "autoOpenChests" | "tradeOffersSteam" | "tradeOffersTitan"
	>;
}) {
	const t = useT();
	const { data, error } = usePlayerSettings({ onFocus: true });
	const save = useSavePlayerSettings();
	const setting = settingOf(name);
	if (!data) {
		return (
			<SettingRow
				description={
					error
						? t("Couldn't load this setting. Reload the page to try again.")
						: setting.description && t(setting.description)
				}
				label={t(setting.label)}
			>
				{error ? null : <Skeleton className="h-8 w-32" />}
			</SettingRow>
		);
	}
	return (
		<PlayerSettingRow
			locked={data.lockedSettings.includes(name)}
			lockedOptions={data.lockedOptions[name]}
			onChange={(value, onSaved) =>
				save.mutate(patchOf(name, value), { onSuccess: onSaved })
			}
			setting={setting}
			value={data.values[name]}
		/>
	);
}
