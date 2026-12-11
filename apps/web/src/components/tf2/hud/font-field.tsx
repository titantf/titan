"use client";

// Picking a font: TF2's built in fonts and the fonts you uploaded, in one
// list. A panel's font style adds its size, weight, outline and shadow.

import type { FontStyle, HudLayout } from "@hype/tf-hud";
import type { SchemeFontDefaults } from "@hype/tf-hud/server";
import { NativeSelect } from "@hype/ui/components/native-select";
import { Switch } from "@hype/ui/components/switch";
import { useId } from "react";

import { withBuiltin } from "@/lib/tf2/hud/layout";
import { fontName, PICKABLE_FONTS } from "@/lib/tf2/hud/look";
import { builtinOfFamily, cssWeight } from "@/lib/tf2/hud/scheme";
import { Field, NumberField, ResetButton } from "./fields";
import type { Edit } from "./use-builder-state";

const BUILTIN = "builtin:";
const DEFAULT = "";

/** The option a font id shows as: a layout's built in source shows as the font itself. */
function optionOf(layout: HudLayout, id: string | undefined): string {
	const source = id ? layout.fonts.find((font) => font.id === id) : undefined;
	if (!source) {
		return DEFAULT;
	}
	return source.kind === "builtin" ? `${BUILTIN}${source.builtin}` : source.id;
}

/** The layout with the picked font in it, and the font's id there. */
export function pickFont(
	layout: HudLayout,
	option: string
): { id: string; layout: HudLayout } | undefined {
	if (option === DEFAULT) {
		return;
	}
	if (option.startsWith(BUILTIN)) {
		const builtin = PICKABLE_FONTS.find(
			(font) => `${BUILTIN}${font.id}` === option
		);
		return builtin ? withBuiltin(layout, builtin.id) : undefined;
	}
	return layout.fonts.some((font) => font.id === option)
		? { id: option, layout }
		: undefined;
}

export function FontPicker({
	defaultName,
	id,
	label,
	layout,
	onPick,
	value,
}: {
	/** What the empty choice is called: what TF2 draws without one. */
	defaultName: string;
	id?: string;
	label: string;
	layout: HudLayout;
	onPick: (option: string) => void;
	value: string | undefined;
}) {
	const uploads = layout.fonts.filter((font) => font.kind === "upload");
	return (
		<NativeSelect
			aria-label={label}
			className="h-8"
			id={id}
			onChange={(event) => onPick(event.target.value)}
			value={optionOf(layout, value)}
		>
			<option value={DEFAULT}>{defaultName}</option>
			<optgroup label="TF2's fonts">
				{PICKABLE_FONTS.map((font) => (
					<option key={font.id} value={`${BUILTIN}${font.id}`}>
						{font.name}
					</option>
				))}
			</optgroup>
			{uploads.length > 0 ? (
				<optgroup label="Your fonts">
					{uploads.map((font) => (
						<option key={font.id} value={font.id}>
							{fontName(font)}
						</option>
					))}
				</optgroup>
			) : null}
		</NativeSelect>
	);
}

const WEIGHTS = [100, 200, 300, 400, 500, 600, 700, 800, 900] as const;
const WEIGHT_NAMES: Readonly<Record<number, string>> = {
	400: "Normal",
	700: "Bold",
};
const FALLBACK_SIZE = 14;

/** A weight on the hundreds the layout keeps. */
function weightStep(weight: number): number {
	return Math.min(900, Math.max(100, Math.round(weight / 100) * 100));
}

/**
 * A panel's font: which font, its size and weight, outline and shadow.
 * `apply` puts a style in the layout; the first change without a style
 * starts from TF2's face.
 */
export function FontStyleField({
	apply,
	edit,
	face,
	label = "Font",
	layout,
	style,
}: {
	apply: (layout: HudLayout, font: FontStyle | undefined) => HudLayout;
	edit: (change: Edit) => void;
	face: SchemeFontDefaults | undefined;
	label?: string;
	layout: HudLayout;
	style: FontStyle | undefined;
}) {
	const id = useId();
	const size = style?.size ?? face?.tall ?? FALLBACK_SIZE;

	/** Changes the style, starting one from TF2's face if there is none. */
	const change = (patch: Partial<FontStyle>) =>
		edit((current) => {
			if (style) {
				return apply(current, { ...style, ...patch });
			}
			const builtin = builtinOfFamily(face?.family ?? "") ?? "tf2build";
			const picked = withBuiltin(current, builtin);
			return apply(picked.layout, { font: picked.id, size, ...patch });
		});

	return (
		<div className="space-y-1.5">
			<Field htmlFor={id} label={label}>
				<FontPicker
					defaultName={face ? `TF2's (${face.family})` : "TF2's"}
					id={id}
					label={label}
					layout={layout}
					onPick={(option) =>
						edit((current) => {
							const picked = pickFont(current, option);
							if (!picked) {
								return apply(current, undefined);
							}
							const base = style ?? { size };
							return apply(picked.layout, { ...base, font: picked.id });
						})
					}
					value={style?.font}
				/>
				{style ? (
					<ResetButton
						label={`${label}: back to TF2's`}
						onReset={() => edit((current) => apply(current, undefined))}
					/>
				) : null}
			</Field>
			<NumberField
				label="Size"
				max={200}
				min={4}
				onChange={(next) => change({ size: Math.round(next) })}
				value={size}
			/>
			<Field label="Weight">
				<NativeSelect
					aria-label="Weight"
					className="h-8 w-32"
					onChange={(event) => change({ weight: Number(event.target.value) })}
					value={String(weightStep(style?.weight ?? cssWeight(face?.weight)))}
				>
					{WEIGHTS.map((weight) => (
						<option key={weight} value={weight}>
							{WEIGHT_NAMES[weight] ?? weight}
						</option>
					))}
				</NativeSelect>
			</Field>
			<Field label="Edge">
				<label className="flex items-center gap-2" htmlFor={`${id}-outline`}>
					<Switch
						checked={style?.outline ?? false}
						id={`${id}-outline`}
						onCheckedChange={(on) => change({ outline: on || undefined })}
					/>
					Outline
				</label>
				<label
					className="ml-3 flex items-center gap-2"
					htmlFor={`${id}-shadow`}
				>
					<Switch
						checked={style?.shadow ?? false}
						id={`${id}-shadow`}
						onCheckedChange={(on) => change({ shadow: on || undefined })}
					/>
					Shadow
				</label>
			</Field>
		</div>
	);
}
