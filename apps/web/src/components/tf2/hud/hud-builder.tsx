"use client";

// The HUD builder: the board on the left, where every element of every
// screen is picked, moved and sized, and the builder's steps on the right:
// start from a preset or a file, change the picked element, set the HUD's
// colours and fonts (your own included), and download it built for
// tf/custom. The layout and its fonts are kept in this browser.

import { findScreen } from "@hype/tf-hud";
import type { HudDefaults } from "@hype/tf-hud/server";
import { Button } from "@hype/ui/components/button";
import { useMemo } from "react";

import { screenPanels } from "@/lib/tf2/hud/frames";
import { ratioValue } from "@/lib/tf2/hud/look";
import { browserLayoutStore } from "@/lib/tf2/hud/store";

import { BoardPane } from "./board-pane";
import { DownloadStep } from "./download-step";
import { ElementsStep } from "./elements-step";
import { HudWaiting } from "./hud-waiting";
import { LookStep } from "./look-step";
import { StartStep } from "./start-step";
import { useBuilderState } from "./use-builder-state";
import { defaultsError, useHudDefaults } from "./use-defaults";
import { useFontFiles } from "./use-font-files";

export function HudBuilder() {
	const defaults = useHudDefaults();
	if (defaults.isPending) {
		return <HudWaiting />;
	}
	if (defaults.isError) {
		return (
			<div className="space-y-3 rounded-2xl bg-muted/50 p-4" role="alert">
				<p className="text-sm">{defaultsError(defaults.error)}</p>
				<Button onClick={() => defaults.refetch()} size="sm" variant="outline">
					Try again
				</Button>
			</div>
		);
	}
	return <Builder defaults={defaults.data} />;
}

function Builder({ defaults }: { defaults: HudDefaults }) {
	const store = useMemo(() => browserLayoutStore(), []);
	const state = useBuilderState(store);
	const fonts = useFontFiles();
	const { layout, screen } = state;
	const elements = useMemo(
		() =>
			screenPanels(
				findScreen(screen),
				defaults,
				layout,
				ratioValue(layout.ratio)
			),
		[defaults, layout, screen]
	);
	if (!state.loaded) {
		return <HudWaiting />;
	}
	return (
		<div className="grid gap-5 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
			<BoardPane elements={elements} state={state} />
			<div className="min-w-0 space-y-3">
				<StartStep defaults={defaults} state={state} />
				<ElementsStep elements={elements} state={state} />
				<LookStep fonts={fonts} state={state} />
				<DownloadStep fonts={fonts} layout={state.layout} />
			</div>
		</div>
	);
}
