"use client";

import {
	fogDistanceOf,
	type ServerThemeLook,
	type ServerThemePreset,
	skyOf,
	THEME_AMOUNTS,
	THEME_COLORS,
	THEME_FOG_COLORS,
	THEME_FOG_DENSITIES,
	THEME_FOG_DISTANCES,
	THEME_FOG_FLASH,
	THEME_LIGHTS,
	THEME_PRESET_TITLE_MAX,
	THEME_SKIES,
	THEME_SKY_GROUPS,
	THEME_STRENGTHS,
	THEME_WEATHERS,
	type ThemeSkyGroup,
} from "@hype/contracts/staff-server-theme-looks";
import { SERVER_THEMES } from "@hype/contracts/staff-server-themes";
import { Button } from "@hype/ui/components/button";
import { ColorPicker } from "@hype/ui/components/color-picker";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import {
	OptionSelect,
	type PickOptions,
} from "@hype/ui/components/option-select";
import { RadioGroup, RadioGroupItem } from "@hype/ui/components/radio-group";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeftIcon, PaletteIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useId, useState } from "react";

import { FilterChips } from "@/components/admin/kit/controls";
import {
	EmptyState,
	Panel,
	PanelTitle,
	StaffPage,
} from "@/components/admin/kit/surface";
import { useFormErrors } from "@/hooks/use-form-errors";

import { LeaveGuard } from "../leave-guard";
import { LoadError, SkeletonRows } from "../staff-list-parts";
import { isPresetChanged } from "./preset-draft";
import {
	lookText,
	startLook,
	stepsWith,
	titleProblem,
	withFogColor,
	withFogEnd,
	withWeather,
} from "./preset-model";
import { SkyPicture } from "./theme-picture";
import {
	THEMES_HREF,
	themePresetsQuery,
	useSavePreset,
	useThemePresets,
} from "./theme-queries";

const GRID = "grid gap-4 sm:grid-cols-2 lg:grid-cols-3";
const groupOf = (sky: string): ThemeSkyGroup => skyOf(sky)?.group ?? "map";
const numbered = (titles: readonly string[], first: number) =>
	titles.map((label, n) => ({ label, value: String(n + first) }));

const LIGHTS = numbered(THEME_LIGHTS, 1);
const AMOUNTS = numbered(THEME_AMOUNTS, 0);
const COLORS = THEME_COLORS.map(({ name, title }) => ({
	label: title,
	value: name,
}));
const DISTANCES = THEME_FOG_DISTANCES.map(({ end, title }) => ({
	label: title,
	value: String(end),
}));

interface PartProps {
	look: ServerThemeLook;
	setLook: (look: ServerThemeLook) => void;
}

/** One choice from a list, with its label. */
function Pick({
	hint,
	label,
	onPick,
	options,
	value,
}: {
	hint?: string;
	label: string;
	onPick: (value: string) => void;
	options: PickOptions;
	value: string;
}) {
	const id = useId();
	return (
		<Field>
			<FieldLabel htmlFor={id}>{label}</FieldLabel>
			<OptionSelect
				id={id}
				onValueChange={onPick}
				options={options}
				value={value}
			/>
			{hint ? <FieldDescription>{hint}</FieldDescription> : null}
		</Field>
	);
}

function SkyPart({
	group,
	look,
	setGroup,
	setLook,
}: PartProps & {
	group: ThemeSkyGroup;
	setGroup: (group: ThemeSkyGroup) => void;
}) {
	const id = useId();
	return (
		<Panel aria-label="Sky" className="space-y-3">
			<PanelTitle
				hint={`Chosen: ${skyOf(look.sky)?.title ?? look.sky}`}
				title="Sky"
			/>
			<FilterChips
				label="Kind of sky"
				onChange={setGroup}
				options={THEME_SKY_GROUPS.map(({ key, title }) => ({
					label: title,
					value: key,
				}))}
				value={group}
			/>
			<RadioGroup
				aria-label="Sky"
				className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5"
				onValueChange={(sky) => setLook({ ...look, sky: String(sky) })}
				value={look.sky}
			>
				{THEME_SKIES.filter((sky) => sky.group === group).map((sky) => (
					<label
						className="flex cursor-pointer flex-col gap-2 rounded-xl bg-tint p-2 has-data-checked:bg-tint-strong has-data-checked:ring-2 has-data-checked:ring-brand"
						htmlFor={`${id}-${sky.name}`}
						key={sky.name}
					>
						<SkyPicture className="w-full" sky={sky.name} />
						<span className="flex gap-2 px-1 pb-1">
							<RadioGroupItem
								className="mt-0.5"
								id={`${id}-${sky.name}`}
								value={sky.name}
							/>
							<span className="min-w-0 font-medium text-sm">{sky.title}</span>
						</span>
					</label>
				))}
			</RadioGroup>
		</Panel>
	);
}

function LightPart({ look, setLook }: PartProps) {
	return (
		<Panel aria-label="Light and colours" className="space-y-4">
			<PanelTitle title="Light and colours" />
			<div className={GRID}>
				<Pick
					label="Light"
					onPick={(value) => setLook({ ...look, light: Number(value) })}
					options={LIGHTS}
					value={String(look.light)}
				/>
				<Pick
					hint="Tints everything a player sees."
					label="Colours"
					onPick={(colors) => setLook({ ...look, colors })}
					options={COLORS}
					value={look.colors}
				/>
				{look.colors ? (
					<Pick
						label="Strength of the colours"
						onPick={(value) => setLook({ ...look, strength: Number(value) })}
						options={stepsWith(THEME_STRENGTHS, look.strength).map((step) => ({
							label: `${step}%`,
							value: String(step),
						}))}
						value={String(look.strength)}
					/>
				) : null}
			</div>
		</Panel>
	);
}

function FogPart({ look, setLook }: PartProps) {
	const { fog } = look;
	const lightning = look.weather.lightning > 0;
	const steps = stepsWith(THEME_FOG_DENSITIES, fog.density).filter(
		(step) => !lightning || step >= THEME_FOG_FLASH
	);
	return (
		<Panel aria-label="Fog" className="space-y-4">
			<PanelTitle title="Fog" />
			<div className={GRID}>
				<Pick
					hint={
						lightning ? "Lightning is a glow in the fog, so it stays on." : ""
					}
					label="Strength"
					onPick={(value) =>
						setLook({ ...look, fog: { ...fog, density: Number(value) } })
					}
					options={steps.map((step) => ({
						label: step === 0 ? "Off: the map's own fog" : `${step}%`,
						value: String(step),
					}))}
					value={String(fog.density)}
				/>
				{fog.density > 0 ? (
					<>
						<Pick
							label="Distance"
							onPick={(value) =>
								setLook({ ...look, fog: withFogEnd(fog, Number(value)) })
							}
							options={DISTANCES}
							value={String(fogDistanceOf(fog.end))}
						/>
						<Field>
							<span className="font-medium text-sm">Colour</span>
							<ColorPicker
								label="Fog colour"
								onValueChange={(color) =>
									setLook({ ...look, fog: withFogColor(fog, color) })
								}
								swatches={THEME_FOG_COLORS}
								value={fog.color}
							/>
						</Field>
					</>
				) : null}
			</div>
		</Panel>
	);
}

function WeatherPart({ look, setLook }: PartProps) {
	return (
		<Panel aria-label="Weather" className="space-y-4">
			<PanelTitle
				hint="Each player's own snow and fog settings still count."
				title="Weather"
			/>
			<div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
				{THEME_WEATHERS.map(({ key, title }) => (
					<Pick
						key={key}
						label={title}
						onPick={(value) => setLook(withWeather(look, key, Number(value)))}
						options={AMOUNTS}
						value={String(look.weather[key])}
					/>
				))}
			</div>
		</Panel>
	);
}

/** Everything a new mix can start from. */
const startOptions = (presets: readonly ServerThemePreset[]): PickOptions => [
	{ label: "The map as it was made", value: "" },
	...(presets.length > 0
		? [
				{
					label: "Presets",
					options: presets.map(({ name, title }) => ({
						label: title,
						value: name,
					})),
				},
			]
		: []),
	{
		label: "Themes",
		options: SERVER_THEMES.map(({ name, title }) => ({
			label: title,
			value: name,
		})),
	},
];

function PresetForm({
	from,
	preset,
}: {
	/** What a new one starts from; "" = the map as it was made. */
	from: string;
	/** The one that is changed; null = a new one. */
	preset: ServerThemePreset | null;
}) {
	const id = useId();
	const router = useRouter();
	const errors = useFormErrors();
	const save = useSavePreset();
	const { presets } = useThemePresets();
	// The version this form started from: a newer one is not overwritten.
	const [seen] = useState(preset?.updatedAt);
	const [first] = useState(() => ({
		look: preset?.look ?? startLook(from, presets),
		title: preset?.title ?? "",
	}));
	const [title, setTitle] = useState(first.title);
	const [start, setStart] = useState(from);
	const [look, setLook] = useState(first.look);
	const [group, setGroup] = useState(() => groupOf(look.sky));
	return (
		<form
			className="space-y-5"
			noValidate
			onSubmit={errors.onSubmit(
				() =>
					save.mutate(
						{ look, name: preset?.name ?? null, seen, title: title.trim() },
						{ onSuccess: () => router.push(THEMES_HREF) }
					),
				() => ({ [id]: titleProblem(title) })
			)}
		>
			<Panel aria-label="Name" className={GRID}>
				<Field>
					<FieldLabel htmlFor={id}>Name</FieldLabel>
					<Input
						{...errors.invalid(id)}
						autoComplete="off"
						id={id}
						maxLength={THEME_PRESET_TITLE_MAX}
						onChange={(event) => {
							setTitle(event.target.value);
							errors.clear(id);
						}}
						placeholder="Quiet woods"
						value={title}
					/>
					{errors.error(id)}
				</Field>
				{preset ? null : (
					<Pick
						hint="Choosing another one starts the mix again."
						label="Start from"
						onPick={(name) => {
							const next = startLook(name, presets);
							setStart(name);
							setLook(next);
							setGroup(groupOf(next.sky));
						}}
						options={startOptions(presets)}
						value={start}
					/>
				)}
			</Panel>
			<SkyPart
				group={group}
				look={look}
				setGroup={setGroup}
				setLook={setLook}
			/>
			<LightPart look={look} setLook={setLook} />
			<FogPart look={look} setLook={setLook} />
			<WeatherPart look={look} setLook={setLook} />
			<div className="flex flex-wrap items-center gap-3">
				<Button busy={save.isPending} type="submit">
					{preset ? "Save on every server" : "Save preset"}
				</Button>
				<p className="text-muted-foreground text-sm">{lookText(look)}</p>
			</div>
			<LeaveGuard
				description={
					preset
						? "Your changes to this preset are not saved and are lost."
						: "The new preset is not saved. What you chose is lost."
				}
				dirty={!save.isSuccess && isPresetChanged({ look, title }, first)}
			/>
		</form>
	);
}

/** Make a preset, or change the one called `name`. */
export function PresetEditor({
	from = "",
	name = null,
}: {
	from?: string;
	name?: string | null;
}) {
	const { data, error, refetch } = useQuery(themePresetsQuery);
	const preset = data?.items.find((one) => one.name === name) ?? null;
	const page = (content: ReactNode) => (
		<StaffPage
			actions={
				<Button
					nativeButton={false}
					render={<Link href={THEMES_HREF} />}
					variant="outline"
				>
					<ArrowLeftIcon data-icon="inline-start" />
					Map themes
				</Button>
			}
			description="A map theme of our own. Every game server gets it, also in the game under !themes."
			title={preset ? `Edit ${preset.title}` : "New preset"}
		>
			{content}
		</StaffPage>
	);
	if (!data) {
		return page(
			error ? (
				<LoadError
					error={error}
					onRetry={() => refetch()}
					title="Could not load the presets"
				/>
			) : (
				<SkeletonRows className="h-40 rounded-xl" count={3} />
			)
		);
	}
	if (name !== null && !preset) {
		return page(
			<EmptyState
				hint="Somebody may have deleted it."
				icon={PaletteIcon}
				title="This preset is gone"
			/>
		);
	}
	return page(<PresetForm from={from} preset={preset} />);
}
