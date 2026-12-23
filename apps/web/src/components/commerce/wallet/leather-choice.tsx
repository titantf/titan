"use client";

import { Skeleton } from "@hype/ui/components/skeleton";

import { SettingSelect } from "@/components/core/player-setting-rows";
import {
	usePlayerSettings,
	useSavePlayerSettings,
} from "@/components/core/use-player-settings";
import { patchOf, sentenceLabel, settingOf } from "@/lib/player-settings";

const LEATHER = settingOf("walletLeather");

/**
 * The "Wallet leather" setting under the wallet itself (#1525): the same
 * choice as in the Loadout, and the wallet changes with the pick. A chunk of
 * its own: it needs the whole list of settings (currency-wallet.tsx).
 */
export function LeatherChoice() {
	const { data, error } = usePlayerSettings();
	const save = useSavePlayerSettings();
	if (LEATHER.type !== "choice") {
		return null;
	}
	if (!data) {
		return error ? (
			<p>Your settings could not be loaded. Try again in a moment.</p>
		) : (
			<Skeleton className="h-7 w-60" />
		);
	}
	const label = sentenceLabel(LEATHER.label);
	return (
		<>
			<span>{label}</span>
			<SettingSelect
				disabled={data.lockedSettings.includes(LEATHER.key)}
				label={label}
				lockedOptions={data.lockedOptions[LEATHER.key]}
				onChange={(value) => save.mutate(patchOf(LEATHER.key, value))}
				setting={LEATHER}
				value={Number(data.values.walletLeather)}
			/>
		</>
	);
}
