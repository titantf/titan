"use client";

// The presets a HUD starts from, each drawn on the game screen as it looks.

import { findScreen, HUD_PRESETS, type HudPreset } from "@hype/tf-hud";
import type { HudDefaults } from "@hype/tf-hud/server";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useMemo } from "react";

import { screenPanels } from "@/lib/tf2/hud/frames";
import { ratioValue } from "@/lib/tf2/hud/look";
import { START_STATE } from "@/lib/tf2/hud/moment";

import { HudBoard } from "./board";
import { DefaultsFailed } from "./defaults-failed";
import { defaultsError, useHudDefaults } from "./use-defaults";

const GAME = findScreen("game");

function PresetCard({
	defaults,
	onPick,
	preset,
}: {
	defaults: HudDefaults;
	onPick: () => void;
	preset: HudPreset;
}) {
	const { layout } = preset;
	const ratio = ratioValue(layout.ratio);
	const elements = useMemo(
		() => screenPanels(GAME, defaults, layout, ratio),
		[defaults, layout, ratio]
	);
	return (
		<button
			className="group flex min-w-0 flex-col justify-start overflow-hidden rounded-xl bg-card text-left outline-none transition-colors hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring"
			onClick={onPick}
			type="button"
		>
			{/* A picture of it: the button is named by the words under it. */}
			<div aria-hidden="true">
				<HudBoard
					ctx={{ layout, screen: GAME.id, state: START_STATE }}
					elements={elements}
					label={`${layout.name} on the game screen`}
					ratio={ratio}
					screen={GAME}
				/>
			</div>
			<span className="block p-2.5">
				<span className="block font-display font-extrabold uppercase leading-tight">
					{layout.name}
				</span>
				<span className="mt-0.5 line-clamp-2 block text-muted-foreground text-xs">
					{preset.description}
				</span>
			</span>
		</button>
	);
}

export function PresetCards({
	className = "grid grid-cols-2 gap-2",
	defaults,
	onPick,
}: {
	className?: string;
	defaults: HudDefaults;
	onPick: (layout: HudPreset["layout"]) => void;
}) {
	return (
		<div className={className}>
			{HUD_PRESETS.map((preset) => (
				<PresetCard
					defaults={defaults}
					key={preset.id}
					onPick={() => onPick(preset.layout)}
					preset={preset}
				/>
			))}
		</div>
	);
}

/**
 * The presets outside the builder, as a way into it. They are drawn from
 * TF2's own placement: out of reach there are none, only a way to try again.
 */
export function HudStarts({
	className,
	onPick,
}: {
	className?: string;
	onPick: (layout: HudPreset["layout"]) => void;
}) {
	const { data, error, isFetching, refetch } = useHudDefaults();
	if (data) {
		return (
			<PresetCards className={className} defaults={data} onPick={onPick} />
		);
	}
	return error ? (
		<DefaultsFailed
			busy={isFetching}
			onRetry={() => refetch()}
			text={defaultsError(error)}
		/>
	) : (
		<div aria-busy="true" className={className}>
			{HUD_PRESETS.map((preset) => (
				<Skeleton className="aspect-[5/4] rounded-xl" key={preset.id} />
			))}
		</div>
	);
}
