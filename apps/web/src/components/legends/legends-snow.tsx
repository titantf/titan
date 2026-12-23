"use client";

import { Switch } from "@hype/ui/components/switch";

import { useSeason, useSnowSetting } from "@/hooks/use-seasonal-theme";

/** The off switch the winter chapter talks about, while snow can fall. */
export function LegendsSnow() {
	const season = useSeason();
	const [enabled, setEnabled] = useSnowSetting();
	if (season !== "christmas") {
		return null;
	}
	return (
		<div className="rotl-snow">
			<Switch
				aria-label="Snow"
				checked={enabled}
				onCheckedChange={setEnabled}
			/>
			<span>Snow on this device</span>
		</div>
	);
}
