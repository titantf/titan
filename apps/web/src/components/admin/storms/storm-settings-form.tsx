"use client";

import {
	STORM_LIMITS,
	type StormSettings,
} from "@hype/contracts/overcharge-storm";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Switch } from "@hype/ui/components/switch";

import { SettingRow, SettingsCard } from "@/components/core/setting-controls";
import { useSavedForm } from "@/hooks/use-saved-form";

import {
	draftNumber,
	draftOf,
	type StormNumber,
	sameSettings,
	settingsOf,
} from "./storm-draft";
import { useStormChange } from "./use-staff-storms";

const NUMBERS: readonly {
	field: StormNumber;
	label: string;
	text: string;
	unit: string;
}[] = [
	{
		field: "perDay",
		label: "Storms a day",
		text: "For each UTC day, most of them in quiet hours. Fewer come when they do not fit.",
		unit: "a day",
	},
	{
		field: "minutes",
		label: "Length",
		text: "How long one Storm lasts.",
		unit: "minutes",
	},
	{
		field: "gapMinutes",
		label: "Shortest gap",
		text: "Time between the end of one Storm and the start of the next.",
		unit: "minutes",
	},
];

/**
 * On or off, how many a day, how long and how far apart; saved together. The
 * page reads `settings` again every minute: what was typed stays.
 */
export function StormSettingsForm({ settings }: { settings: StormSettings }) {
	const { base, draft, setDraft, ...edit } = useSavedForm(settings, draftOf);
	const change = useStormChange();
	const next = settingsOf(draft);
	return (
		<SettingsCard
			description="Saving plans today and tomorrow again. A Storm that players were told about stays."
			id="storms-settings"
			title="Settings"
		>
			<form
				className="divide-y"
				onSubmit={(event) => {
					event.preventDefault();
					if (next) {
						change.mutate(
							{ kind: "save", settings: { ...next, seen: base } },
							{
								onError: edit.refused,
								onSuccess: (storms) => edit.saved(draft, storms.settings),
							}
						);
					}
				}}
			>
				<SettingRow
					description="Turned off, every Storm that has not started is called off. You can still start one yourself."
					id="storms-enabled"
					label="Planned Storms"
				>
					<Switch
						aria-label="Planned Storms"
						checked={draft.enabled}
						onCheckedChange={(enabled) => setDraft({ ...draft, enabled })}
					/>
				</SettingRow>
				{NUMBERS.map(({ field, label, text, unit }) => {
					const { max, min } = STORM_LIMITS[field];
					const wrong = draftNumber(field, draft[field]) === null;
					return (
						<SettingRow
							description={`${text} ${min} to ${max}.`}
							id={`storms-${field}`}
							key={field}
							label={label}
						>
							<Input
								aria-invalid={wrong}
								aria-label={`${label}, ${min} to ${max}`}
								className="w-20 tabular-nums"
								inputMode="numeric"
								max={max}
								min={min}
								onChange={(event) =>
									setDraft({ ...draft, [field]: event.target.value })
								}
								required
								step={1}
								type="number"
								value={draft[field]}
							/>
							<span className="text-muted-foreground text-sm">{unit}</span>
						</SettingRow>
					);
				})}
				<div className="pt-3">
					<Button
						busy={change.isPending}
						disabled={!next || sameSettings(next, base)}
						type="submit"
					>
						Save
					</Button>
				</div>
			</form>
		</SettingsCard>
	);
}
