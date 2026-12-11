"use client";

// An element's own settings (the hitmarker's sound, the damage numbers'
// colour, the crosshair's size): one field for each, by its type, starting
// from TF2's value.

import type { HudLayout, SettingDef, SettingValue } from "@hype/tf-hud";
import { Switch } from "@hype/ui/components/switch";

import type { BoardElement } from "@/lib/tf2/hud/frames";
import { setSetting } from "@/lib/tf2/hud/layout";
import {
	defaultSetting,
	ownSetting,
	settingBool,
	settingColour,
	settingFace,
	settingFontStyle,
	settingNumber,
	settingText,
} from "@/lib/tf2/hud/setting-values";

import {
	ColourField,
	Field,
	NumberField,
	ResetButton,
	TextField,
} from "./fields";
import { FontStyleField } from "./font-field";
import type { Edit } from "./use-builder-state";

const TEXT_MAX = 64;

function SettingField({
	def,
	edit,
	element,
	layout,
}: {
	def: SettingDef;
	edit: (change: Edit) => void;
	element: BoardElement;
	layout: HudLayout;
}) {
	const { element: id, screen } = element.target;
	const put = (current: HudLayout, value: SettingValue | undefined) =>
		setSetting(current, screen, id, def.id, value);
	const set = (value: SettingValue | undefined) =>
		edit((current) => put(current, value));
	const own = ownSetting(element, def.id) !== undefined;
	const reset = own ? (
		<ResetButton
			label={`${def.name}: back to TF2's`}
			onReset={() => set(undefined)}
		/>
	) : null;

	switch (def.type) {
		case "bool":
			return (
				<Field label={def.name}>
					<Switch
						aria-label={def.name}
						checked={settingBool(element, def.id, false)}
						onCheckedChange={(on) => set(on)}
					/>
					{reset}
				</Field>
			);
		case "int":
		case "number":
			return (
				<div className="flex items-center">
					<div className="flex-1">
						<NumberField
							label={def.name}
							max={def.max}
							min={def.min}
							onChange={(value) =>
								set(def.type === "int" ? Math.round(value) : value)
							}
							value={settingNumber(element, def.id, def.min ?? 0)}
						/>
					</div>
					{reset}
				</div>
			);
		case "text":
			return (
				<div className="flex items-center">
					<div className="flex-1">
						<TextField
							label={def.name}
							maxLength={TEXT_MAX}
							onChange={(value) =>
								set(
									value === defaultSetting(element, def.id) ? undefined : value
								)
							}
							value={settingText(element, def.id, "")}
						/>
					</div>
					{reset}
				</div>
			);
		case "colour":
			return (
				<ColourField
					fallback={settingColour(element, def.id)}
					label={def.name}
					onChange={(hex) => set(hex)}
					value={own ? settingColour(element, def.id) : undefined}
				/>
			);
		case "font":
			return (
				<FontStyleField
					apply={put}
					edit={edit}
					face={settingFace(element, def.id)}
					label={def.name}
					layout={layout}
					style={settingFontStyle(element, def.id)}
				/>
			);
		default:
			return null;
	}
}

export function ElementSettings({
	edit,
	element,
	layout,
}: {
	edit: (change: Edit) => void;
	element: BoardElement;
	layout: HudLayout;
}) {
	if (element.def.settings.length === 0) {
		return null;
	}
	return (
		<div className="space-y-1.5">
			{element.def.settings.map((def) => (
				<SettingField
					def={def}
					edit={edit}
					element={element}
					key={def.id}
					layout={layout}
				/>
			))}
		</div>
	);
}
