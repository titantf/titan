"use client";

import { Switch } from "@hype/ui/components/switch";

import { SettingRow } from "@/components/core/setting-controls";
import { useSeason, useSnowSetting } from "@/hooks/use-seasonal-theme";

/** Settings > Customization: the snow switch, while a snowy season is on. */
export function SnowSettingRow() {
	const season = useSeason();
	const [enabled, setEnabled] = useSnowSetting();
	if (season !== "christmas") {
		return null;
	}
	return (
		<SettingRow
			description="Falling snow over the site from 1 December to 15 January. Never shown with the quiet look or reduced motion. Saved on this device."
			label="Snow"
		>
			<Switch
				aria-label="Snow"
				checked={enabled}
				onCheckedChange={setEnabled}
			/>
		</SettingRow>
	);
}
