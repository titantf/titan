"use client";

import type { PerkControl } from "@/components/commerce/perk-control";
import { SettingsSkeleton } from "@/components/core/setting-controls";
import { usePlayerSettings } from "@/components/core/use-player-settings";
import { useSettings } from "@/components/core/use-settings";
import { QueryError } from "@/components/site/query-state";

import { PlusInGameForm } from "./plus-in-game";
import { PlusProfileCard } from "./plus-profile-card";

/**
 * One Titan+ perk's settings outside the Loadout, for a player with Titan+:
 * the shop's perk dialog loads it on demand. The same cards and the same
 * saved settings as the Loadout's (plus-settings.tsx).
 */
export function PlusPerkForm({ control }: { control: PerkControl }) {
	const account = useSettings();
	const settings = usePlayerSettings({ onFocus: true });
	if (account.isPending || settings.isPending) {
		return <SettingsSkeleton rows={2} />;
	}
	if (!(account.data && settings.data)) {
		return (
			<QueryError
				error={account.error ?? settings.error}
				onRetry={() => {
					account.refetch();
					settings.refetch();
				}}
				title="Couldn't load your settings"
			/>
		);
	}
	const props = { data: account.data, settings: settings.data };
	return control.card === "profile" ? (
		<PlusProfileCard {...props} />
	) : (
		<PlusInGameForm {...props} only={control.keys} />
	);
}
