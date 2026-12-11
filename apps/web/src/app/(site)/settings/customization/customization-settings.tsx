"use client";

import { Switch } from "@hype/ui/components/switch";
import { cn } from "@hype/ui/lib/utils";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";

import {
	SettingRow,
	SettingsCard,
	SettingsSkeleton,
} from "@/components/core/setting-controls";
import { useSaveSettings, useSettings } from "@/components/core/use-settings";
import { FlairSettings } from "@/components/flair/flair-settings";
import { SnowSettingRow } from "@/components/seasonal/snow-toggle";
import { LogoMark } from "@/components/site/logo";
import { NavbarPicker } from "@/components/site/navbar-picker";
import { TeamPicker } from "@/components/site/team-picker";
import { PageBackgroundRow } from "@/components/tf2/backdrop/page-background-row";
import { useLook } from "@/hooks/use-look";
import type { Depth } from "@/lib/accent";
import { ACCENTS } from "@/lib/accent";
import { playSfx, useSfxMuted } from "@/lib/sfx";

/**
 * The four appearances, in the account's `customization.dark` numbers
 * (0 system, 1 dark, 2 light, 3 lights out). Dark is the dim graphite page,
 * Lights out the full-black one; the system's dark mode is full black too.
 */
const MODES = [
	{ dark: 0, label: "System", theme: "system", depth: "black" },
	{ dark: 2, label: "Light", theme: "light", depth: "black" },
	{ dark: 1, label: "Dark", theme: "dark", depth: "dim" },
	{ dark: 3, label: "Lights out", theme: "dark", depth: "black" },
] as const satisfies readonly {
	dark: number;
	label: string;
	theme: string;
	depth: Depth;
}[];

/** The page and card colours each tile shows, fixed, whatever the theme is. */
const TILE: Record<number, { page: string; card: string; line: string }> = {
	0: { card: "", line: "", page: "" },
	1: {
		card: "bg-[oklch(0.245_0.009_245)]",
		line: "bg-white/25",
		page: "bg-[oklch(0.17_0.008_245)]",
	},
	2: {
		card: "bg-[oklch(0.95_0.007_245)]",
		line: "bg-black/15",
		page: "bg-white",
	},
	3: {
		card: "bg-[oklch(0.215_0.007_245)]",
		line: "bg-white/25",
		page: "bg-black",
	},
};

function MiniPage({ dark }: { dark: number }) {
	const tile = TILE[dark] ?? TILE[2];
	return (
		<span
			aria-hidden="true"
			className={cn("flex h-full w-full gap-1.5 p-2", tile?.page)}
		>
			<span className="flex w-3 flex-col items-center gap-1 pt-0.5">
				<span className="size-2 rounded-full bg-brand" />
				<span className={cn("h-1 w-2 rounded-full", tile?.line)} />
				<span className={cn("h-1 w-2 rounded-full", tile?.line)} />
			</span>
			<span className="flex flex-1 flex-col gap-1">
				<span className={cn("h-1.5 w-2/3 rounded-full", tile?.line)} />
				<span className={cn("flex-1 rounded-md p-1", tile?.card)}>
					<span className="block h-1.5 w-1/2 rounded-full bg-brand" />
				</span>
			</span>
		</span>
	);
}

function ModeTile({
	mode,
	active,
	onPick,
	disabled,
}: {
	mode: (typeof MODES)[number];
	active: boolean;
	onPick: () => void;
	disabled?: boolean;
}) {
	return (
		<button
			aria-pressed={active}
			className="group/mode flex flex-col gap-2 rounded-2xl p-1.5 text-left outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-muted"
			disabled={disabled}
			onClick={onPick}
			type="button"
		>
			<span
				className={cn(
					"relative block aspect-[4/3] overflow-hidden rounded-xl ring-1 ring-foreground/10 transition-shadow",
					active && "ring-2 ring-foreground"
				)}
			>
				{mode.dark === 0 ? (
					<span className="absolute inset-0 flex">
						<span className="w-1/2 overflow-hidden">
							<span className="block h-full w-[200%]">
								<MiniPage dark={2} />
							</span>
						</span>
						<span className="relative w-1/2 overflow-hidden">
							<span className="absolute inset-y-0 right-0 block h-full w-[200%]">
								<MiniPage dark={3} />
							</span>
						</span>
					</span>
				) : (
					<span className="absolute inset-0 flex">
						<MiniPage dark={mode.dark} />
					</span>
				)}
			</span>
			<span className="px-1 pb-0.5 font-semibold text-sm">{mode.label}</span>
		</button>
	);
}

/** A small slice of the site in the current look: it changes as you pick. */
function Preview() {
	const { look } = useLook();
	const accent = ACCENTS.find((option) => option.id === look.accent);
	return (
		<div
			aria-label="Preview"
			className="flex gap-3 overflow-hidden rounded-2xl bg-background p-3 sm:p-4"
			role="img"
		>
			<div className="flex w-10 shrink-0 flex-col items-center gap-2.5 pt-0.5">
				<LogoMark className="size-8" small />
				<span className="grid size-10 place-items-center rounded-full bg-muted">
					<span className="h-2.5 w-4 rounded-sm bg-foreground" />
				</span>
				<span className="h-2.5 w-4 rounded-sm bg-foreground/30" />
				<span className="h-2.5 w-4 rounded-sm bg-foreground/30" />
			</div>
			<div className="min-w-0 flex-1 space-y-3">
				<div className="flex flex-wrap items-baseline justify-between gap-x-3">
					<p className="font-display font-extrabold text-2xl uppercase leading-tight">
						Payload race
					</p>
					<span className="font-semibold text-brand-text text-sm">
						{accent?.name}
					</span>
				</div>
				<div className="rounded-xl bg-card p-3">
					<div className="flex items-center justify-between gap-3 text-sm">
						<span className="font-semibold">Badwater Basin</span>
						<span className="rounded-full bg-brand px-2 py-0.5 font-bold text-[11px] text-brand-foreground">
							2X XP
						</span>
					</div>
					<div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-tint">
						<div className="h-full w-2/3 rounded-full bg-brand" />
					</div>
					<div className="mt-3 flex items-center gap-3">
						<span className="inline-flex h-8 items-center rounded-full bg-brand px-3.5 font-bold text-brand-foreground text-xs">
							Join server
						</span>
						<span className="font-semibold text-brand-text text-xs underline underline-offset-4">
							View players
						</span>
					</div>
				</div>
			</div>
		</div>
	);
}

export function CustomizationSettings() {
	const { data, isPending } = useSettings();
	const { theme, setTheme } = useTheme();
	const { look, setLook } = useLook();
	const [sfxMuted, setSfxMuted] = useSfxMuted();
	const save = useSaveSettings("customization", { silent: true });
	// next-themes only knows the theme after mount.
	const [mounted, setMounted] = useState(false);
	useEffect(() => setMounted(true), []);
	if (isPending || !data) {
		return <SettingsSkeleton rows={4} />;
	}
	let currentMode: number | null = null;
	if (mounted) {
		if (theme === "light") {
			currentMode = 2;
		} else if (theme === "dark") {
			currentMode = look.depth === "dim" ? 1 : 3;
		} else {
			currentMode = 0;
		}
	}
	return (
		<>
			<SettingsCard
				description="Make the site yours. Changes show at once and follow you to every device you sign in on."
				title="Theme"
			>
				<div className="pt-1 pb-4">
					<Preview />
				</div>
				<div className="space-y-3 py-4">
					<div className="space-y-0.5">
						<p className="font-medium text-sm">Accent colour</p>
						<p className="text-muted-foreground text-xs">
							Buttons, links, badges and highlights. The first four are the TF2
							team colours.
						</p>
					</div>
					<TeamPicker className="-mx-1.5" set="all" />
				</div>
				<div className="space-y-3 py-4">
					<div className="space-y-0.5">
						<p className="font-medium text-sm">Appearance</p>
						<p className="text-muted-foreground text-xs">
							Dark is a soft graphite. Lights out is pure black, best on OLED
							screens.
						</p>
					</div>
					<div className="-mx-1.5 grid grid-cols-2 gap-1 sm:grid-cols-4">
						{MODES.map((mode) => (
							<ModeTile
								active={currentMode === mode.dark}
								key={mode.dark}
								mode={mode}
								onPick={() => {
									setTheme(mode.theme);
									setLook({ depth: mode.depth });
									save.mutate({ dark: mode.dark });
								}}
							/>
						))}
					</div>
				</div>
				<NavbarPicker />
				<SettingRow
					description="A narrower column for easier reading on wide screens."
					label="Boxed layout"
				>
					<Switch
						aria-label="Boxed layout"
						checked={look.boxed}
						onCheckedChange={(boxed) => {
							setLook({ boxed });
							save.mutate({ boxed });
						}}
					/>
				</SettingRow>
				<SettingRow
					description="One calm column: a menu of words, your device's own font, thin lines instead of cards, and no side panels. Saved on this device."
					label="Quiet look"
				>
					<Switch
						aria-label="Quiet look"
						checked={look.quiet}
						onCheckedChange={(quiet) => setLook({ quiet })}
					/>
				</SettingRow>
				<PageBackgroundRow />
				<SnowSettingRow />
				<SettingRow
					description="Play sounds when you open crates and buy things."
					label="Sounds"
				>
					<Switch
						aria-label="Sounds"
						checked={!sfxMuted}
						onCheckedChange={(on) => {
							setSfxMuted(!on);
							if (on) {
								playSfx("tick");
							}
						}}
					/>
				</SettingRow>
			</SettingsCard>
			<FlairSettings />
		</>
	);
}
