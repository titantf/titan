"use client";

import {
	THEME_COLOUR_KEYS,
	THEME_EXTRA_KEYS,
	THEME_PALETTE_KEYS,
	type ThemeColourKey,
	type ThemeExtraKey,
	type ThemeLook,
	type ThemePalette,
} from "@hype/contracts/theme-look";
import {
	readablePalette,
	type ThemeTime,
	themeColours,
} from "@hype/contracts/theme-readable";
import { Skeleton } from "@hype/ui/components/skeleton";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowRightIcon } from "lucide-react";

import { ColorRow } from "./color-row";
import { correctedTo } from "./design-model";
import { setsOfScene } from "./designs-api";
import { READY_PALETTES } from "./palettes";
import { PickTile } from "./pick-tile";
import { type NamedSet, scenePicture } from "./scene-colors";
import type { Designer, Working } from "./use-designer";

const LABELS: Readonly<Record<ThemeColourKey, string>> = {
	bar: "Progress bars",
	border: "Borders",
	button: "Buttons",
	card: "Cards",
	heading: "Headings",
	link: "Links",
	page: "Page",
	quiet: "Quiet text",
	text: "Text",
};
const LOADING_SETS = [1, 2, 3, 4] as const;
const SETS_KEPT_MS = 60_000;

/** The color sets of the scene on the page. */
function useSceneSets({ look }: Working) {
	const { scene } = look;
	return useQuery({
		gcTime: SETS_KEPT_MS,
		placeholderData: keepPreviousData,
		queryFn: () => setsOfScene(scene, look),
		// A picture that is only moved keeps its colors.
		queryKey: ["theme-designer", "sets", scenePicture(scene) ?? scene],
		staleTime: Number.POSITIVE_INFINITY,
	});
}

const samePalette = (a: ThemePalette, b: ThemePalette) =>
	THEME_COLOUR_KEYS.every((key) => a[key] === b[key]);

/** What each color on top is while the member picked none. */
function followed(shown: ThemePalette): Record<ThemeExtraKey, string> {
	const { quiet, strong } = themeColours(shown);
	const { button, text } = shown;
	return { bar: button, border: strong, heading: text, link: button, quiet };
}

/** A set of colors as four stripes. */
function SetTile({
	look,
	onPick,
	set,
	time,
}: {
	look: ThemeLook;
	onPick: (set: NamedSet) => void;
	set: NamedSet;
	time: ThemeTime;
}) {
	return (
		<PickTile
			className="flex aspect-[5/2]"
			label={set.name}
			onPick={() => onPick(set)}
			selected={
				samePalette(set.day, look.day) && samePalette(set.night, look.night)
			}
		>
			{THEME_PALETTE_KEYS.map((key) => (
				<span
					className="flex-1"
					key={key}
					style={{ backgroundColor: set[time][key] }}
				/>
			))}
		</PickTile>
	);
}

function Chip({ color }: { color: string }) {
	return (
		<span
			aria-hidden="true"
			className="size-4 shrink-0 rounded-full ring-1 ring-border"
			style={{ backgroundColor: color }}
		/>
	);
}

/** What was picked, and what players see instead. */
function Correction({
	id,
	picked,
	shown,
}: {
	id: string;
	picked: string;
	shown: string;
}) {
	return (
		<span
			className="flex items-center gap-1.5 text-muted-foreground text-xs"
			id={id}
		>
			<Chip color={picked} />
			<ArrowRightIcon aria-hidden="true" className="size-3" />
			<Chip color={shown} />
			Shown a little {correctedTo(picked, shown)}
		</span>
	);
}

/** Sets that suit the scene, ready ones, then the colors one by one. */
export function ColorsTab({
	dark,
	designer,
	working,
}: {
	dark: boolean;
	designer: Designer;
	working: Working;
}) {
	const time = dark ? "night" : "day";
	const { look } = working;
	const palette = look[time];
	const { fixed, palette: shown } = readablePalette(palette, time);
	const { data: sets } = useSceneSets(working);

	const putSet = ({ day, night }: NamedSet) =>
		designer.setLook((old) => ({ ...old, day, night }));
	const putColor = (key: ThemeColourKey, hex: string) =>
		designer.setLook((old) => ({
			...old,
			[time]: { ...old[time], [key]: hex },
		}));
	const clear = (key: ThemeExtraKey) =>
		designer.setLook((old) => {
			const { [key]: _gone, ...rest } = old[time];
			return { ...old, [time]: rest };
		});
	const swatches = (key: ThemeColourKey) =>
		(sets ?? []).map((set) => ({
			hex: set[time][key] ?? set[time].button,
			name: set.name,
		}));
	const follows = followed(shown);
	const extra = (key: ThemeColourKey): ThemeExtraKey | undefined =>
		THEME_EXTRA_KEYS.find((one) => one === key && palette[one]);

	const row = (key: ThemeColourKey, usual: string) => {
		const id = `theme-color-${key}`;
		const picked = palette[key];
		const seen = shown[key];
		const corrected = picked && seen && fixed.includes(key);
		const own = extra(key);
		return (
			<ColorRow
				describedBy={corrected ? `${id}-note` : undefined}
				id={id}
				key={key}
				label={LABELS[key]}
				onClear={own ? () => clear(own) : undefined}
				onColor={(hex) => putColor(key, hex)}
				swatches={swatches(key)}
				value={picked ?? usual}
			>
				{corrected ? (
					<Correction id={`${id}-note`} picked={picked} shown={seen} />
				) : null}
			</ColorRow>
		);
	};

	return (
		<div className="space-y-5">
			<section className="space-y-2">
				<h2 className="font-medium text-sm">From your scene</h2>
				<div className="grid grid-cols-2 gap-3">
					{sets
						? sets.map((set) => (
								<SetTile
									key={set.name}
									look={look}
									onPick={putSet}
									set={set}
									time={time}
								/>
							))
						: LOADING_SETS.map((tile) => (
								<Skeleton className="aspect-[5/2] rounded-xl" key={tile} />
							))}
				</div>
			</section>
			<section className="space-y-2">
				<h2 className="font-medium text-sm">Ready colours</h2>
				<div className="grid grid-cols-3 gap-3">
					{READY_PALETTES.map((set) => (
						<SetTile
							key={set.name}
							look={look}
							onPick={putSet}
							set={set}
							time={time}
						/>
					))}
				</div>
			</section>
			<section className="space-y-1">
				<h2 className="font-medium text-sm">
					{dark ? "Colours in dark mode" : "Colours in light mode"}
				</h2>
				{THEME_PALETTE_KEYS.map((key) => row(key, palette[key]))}
				<h3 className="pt-3 text-muted-foreground text-xs">
					These follow the colours above until you pick one.
				</h3>
				{THEME_EXTRA_KEYS.map((key) => row(key, follows[key]))}
				<p className="pt-1 text-muted-foreground text-xs">
					Players always see a version they can read. Your own choice is kept.
				</p>
			</section>
		</div>
	);
}
