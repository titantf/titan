"use client";

// Step 3: the whole HUD's look. The theme's colours (text, numbers and
// the state colours TF2 lights), the font for each role (numbers, text,
// small print), your own fonts, and TF2's HUD switches.

import type { FontRole } from "@hype/tf-hud";
import { BUILTIN_FONTS, FONT_ROLES, THEME_COLOURS } from "@hype/tf-hud";
import { Switch } from "@hype/ui/components/switch";
import { useId } from "react";

import { setRoleFont, setThemeColour, setToggle } from "@/lib/tf2/hud/layout";
import {
	ROLE_DEFAULTS,
	ROLE_NAMES,
	THEME_NAMES,
	TOGGLES,
} from "@/lib/tf2/hud/look";

import { SfmStep } from "../sfm/sfm-step";
import { ColourField, Field } from "./fields";
import { FontPicker, pickFont } from "./font-field";
import { FontUploads } from "./font-uploads";
import { stepNumber } from "./steps";
import type { BuilderState } from "./use-builder-state";
import type { FontFiles } from "./use-font-files";

const ROLES = Object.keys(FONT_ROLES) as FontRole[];

function builtinName(role: FontRole): string {
	const id = ROLE_DEFAULTS[role];
	return BUILTIN_FONTS.find((font) => font.id === id)?.name ?? id;
}

function RoleFont({ role, state }: { role: FontRole; state: BuilderState }) {
	const id = useId();
	const { edit, layout } = state;
	return (
		<Field htmlFor={id} label={ROLE_NAMES[role]}>
			<FontPicker
				defaultName={`TF2's (${builtinName(role)})`}
				id={id}
				label={`${ROLE_NAMES[role]} font`}
				layout={layout}
				onPick={(option) =>
					edit((current) => {
						const picked = pickFont(current, option);
						const source = picked?.layout.fonts.find(
							(font) => font.id === picked.id
						);
						return setRoleFont(picked?.layout ?? current, role, source);
					})
				}
				value={layout.theme.fonts[role]}
			/>
		</Field>
	);
}

function Heading({ children }: { children: string }) {
	return (
		<h3 className="text-muted-foreground pt-1 text-xs font-medium uppercase">
			{children}
		</h3>
	);
}

export function LookStep({
	fonts,
	state,
}: {
	fonts: FontFiles;
	state: BuilderState;
}) {
	const { edit, layout } = state;
	const id = useId();
	return (
		<SfmStep n={stepNumber("Look")} title="Look">
			<Heading>Colours</Heading>
			<div className="space-y-1.5">
				{THEME_COLOURS.map((key) => (
					<ColourField
						key={key}
						label={THEME_NAMES[key]}
						onChange={(hex) =>
							edit((current) => setThemeColour(current, key, hex))
						}
						value={layout.theme.colours[key]}
					/>
				))}
			</div>
			<Heading>Fonts</Heading>
			<div className="space-y-1.5">
				{ROLES.map((role) => (
					<RoleFont key={role} role={role} state={state} />
				))}
			</div>
			<FontUploads files={fonts} state={state} />
			<Heading>Switches</Heading>
			<div className="grid gap-2 sm:grid-cols-2">
				{TOGGLES.map((toggle) => (
					<label
						className="flex items-center gap-2 text-sm"
						htmlFor={`${id}-${toggle.id}`}
						key={toggle.id}
					>
						<Switch
							checked={layout.toggles[toggle.id]}
							id={`${id}-${toggle.id}`}
							onCheckedChange={(on) =>
								edit((current) => setToggle(current, toggle.id, on))
							}
						/>
						{toggle.name}
					</label>
				))}
			</div>
		</SfmStep>
	);
}
