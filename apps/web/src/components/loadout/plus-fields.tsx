"use client";

import type {
	PlayerSettingKey,
	PlayerSettingsPatch,
	PlayerSettingsResponse,
} from "@hype/contracts/player-settings";
import { Button } from "@hype/ui/components/button";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { Switch } from "@hype/ui/components/switch";
import type { ReactNode } from "react";

import {
	ColourInput,
	LockBadge,
	SettingSelect,
} from "@/components/core/player-setting-controls";
import { SettingRow } from "@/components/core/setting-controls";
import { NewBadge } from "@/components/site/new-badge";
import { useT } from "@/i18n/provider";
import { isColour } from "@/lib/hex-colour";
import {
	type ListedSetting,
	type SettingValue,
	sentenceLabel,
	settingsIn,
} from "@/lib/player-settings";
import { settingAnchor } from "@/lib/settings-index";

/** The Titan+ settings of the shared list. */
export const PLUS_SETTINGS = settingsIn("plus");
/** The ones the game servers read (the In-game card). */
export const IN_GAME = PLUS_SETTINGS.filter(({ usedBy }) =>
	usedBy.includes("game")
);
/** The ones only the website reads (the Titan+ profile card). */
export const ON_PROFILE = PLUS_SETTINGS.filter(
	({ usedBy }) => !usedBy.includes("game")
);

export const nothing = () => undefined;

/** An example in the empty box of a text. */
const EXAMPLES: Partial<Record<PlayerSettingKey, string>> = {
	customTitle: "Supporter",
	joinMessage: "{name} has arrived",
};

/** The settings of `list` that differ from what is saved. */
export const changedIn = (
	list: readonly ListedSetting[],
	values: PlayerSettingsResponse["values"],
	saved: PlayerSettingsResponse["values"]
) => list.filter(({ key }) => values[key] !== saved[key]);

/** Every colour of `list` is one the server takes. */
export const coloursOk = (
	list: readonly ListedSetting[],
	values: PlayerSettingsResponse["values"]
) =>
	list.every(
		(setting) =>
			setting.type !== "colour" ||
			isColour(String(values[setting.key]), setting.alpha)
	);

/** What was typed while a save ran stays in the draft. */
export const keepNewer =
	(patch: PlayerSettingsPatch) => (now: PlayerSettingsPatch) =>
		Object.fromEntries(
			Object.entries(now).filter(
				([key, value]) => patch[key as PlayerSettingKey] !== value
			)
		) as PlayerSettingsPatch;

interface FieldProps {
	locked: boolean;
	onChange: (value: SettingValue) => void;
	setting: ListedSetting;
	value: SettingValue;
}

/** Text or a colour: its name over the box. */
function TypedField({ locked, onChange, setting, value }: FieldProps) {
	const t = useT();
	const id = `plus-${setting.key}`;
	const label = t(sentenceLabel(setting.label));
	const lock = locked ? <LockBadge access={setting.access} /> : null;
	return (
		<div className="space-y-1.5" id={settingAnchor(setting.key)}>
			<div className="flex flex-wrap items-center gap-x-2 gap-y-1">
				<Label htmlFor={id}>{label}</Label>
				{lock}
				<NewBadge anchor={settingAnchor(setting.key)} />
			</div>
			{setting.type === "colour" ? (
				<ColourInput
					alpha={setting.alpha}
					disabled={locked}
					id={id}
					label={label}
					onChange={onChange}
					value={String(value)}
				/>
			) : (
				<Input
					disabled={locked}
					id={id}
					maxLength={setting.type === "text" ? setting.maxLength : undefined}
					onChange={(event) => onChange(event.target.value)}
					placeholder={EXAMPLES[setting.key]}
					value={String(value)}
				/>
			)}
			{setting.description ? (
				<p className="text-muted-foreground text-xs">
					{t(setting.description)}
				</p>
			) : null}
		</div>
	);
}

/** A choice with its dropdown, or a switch: one settings line. */
function ChoiceField({ locked, onChange, setting, value }: FieldProps) {
	const t = useT();
	const label = t(sentenceLabel(setting.label));
	let control: ReactNode = null;
	if (setting.type === "boolean") {
		control = (
			<Switch
				aria-label={label}
				checked={Boolean(value)}
				disabled={locked}
				onCheckedChange={onChange}
			/>
		);
	} else if (setting.type === "choice" || setting.type === "integer") {
		control = (
			<SettingSelect
				disabled={locked}
				label={label}
				onChange={onChange}
				setting={setting}
				value={value as number | string}
			/>
		);
	}
	return control ? (
		<SettingRow
			badge={locked ? <LockBadge access={setting.access} /> : undefined}
			description={setting.description && t(setting.description)}
			id={settingAnchor(setting.key)}
			label={label}
		>
			{control}
		</SettingRow>
	) : null;
}

const isTyped = ({ type }: ListedSetting) =>
	type === "colour" || type === "text";

/** Some Titan+ settings: what is typed in a grid, then the choices as lines. */
export function PlusFields({
	before,
	locked,
	onChange,
	settings,
	values,
}: {
	/** More fields at the start of the grid. */
	before?: ReactNode;
	locked: readonly PlayerSettingKey[];
	onChange: (key: PlayerSettingKey, value: SettingValue) => void;
	settings: readonly ListedSetting[];
	values: PlayerSettingsResponse["values"];
}) {
	const propsOf = (setting: ListedSetting) => ({
		locked: locked.includes(setting.key),
		onChange: (value: SettingValue) => onChange(setting.key, value),
		setting,
		value: values[setting.key],
	});
	return (
		<>
			<div className="grid gap-4 py-3 sm:grid-cols-2">
				{before}
				{settings.filter(isTyped).map((setting) => (
					<TypedField key={setting.key} {...propsOf(setting)} />
				))}
			</div>
			{settings
				.filter((setting) => !isTyped(setting))
				.map((setting) => (
					<ChoiceField key={setting.key} {...propsOf(setting)} />
				))}
		</>
	);
}

/** A card's save button, with why the last save failed. */
export function PlusSaveBar({
	disabled,
	label,
	problem,
	saving,
}: {
	disabled: boolean;
	label: string;
	problem: string | null;
	saving: boolean;
}) {
	const t = useT();
	const text = saving ? t("Saving…") : label;
	return (
		<div className="flex flex-wrap items-center justify-end gap-3 pt-3">
			<p className="text-destructive text-sm" role="alert">
				{problem ? t("Not saved. {problem}", { problem }) : null}
			</p>
			<Button busy={saving} disabled={disabled} size="sm" type="submit">
				{text}
			</Button>
		</div>
	);
}
