"use client";

// The HUD builder: the board on the left, where every element of every
// screen is picked, moved and sized, and the builder's steps on the right:
// start from a preset or a file, change the picked element, set the HUD's
// colours and fonts (your own included), and finish it. The last step is the
// page's: titan.tf downloads the HUD built for tf/custom, the launcher
// installs it. The layout and its fonts are kept in this browser.

import { findScreen, type HudLayout } from "@hype/tf-hud";
import type { HudDefaults } from "@hype/tf-hud/server";
import { cn } from "@hype/ui/lib/utils";
import { type ReactNode, useEffect, useMemo } from "react";

import type { FontFile } from "@/lib/tf2/hud/font-files";
import { screenPanels } from "@/lib/tf2/hud/frames";
import { ratioValue } from "@/lib/tf2/hud/look";
import { staysUnder } from "@/lib/tf2/hud/moment";
import { browserLayoutStore } from "@/lib/tf2/hud/store";

import { BoardPane } from "./board-pane";
import { DefaultsFailed } from "./defaults-failed";
import { ElementsStep } from "./elements-step";
import { HudWaiting } from "./hud-waiting";
import { LookStep } from "./look-step";
import { StartStep } from "./start-step";
import { StepPanel, StepsAsTabs } from "./step-panel";
import { BUILDER_COLUMNS, LAST_STEP } from "./steps";
import { TabbedSteps } from "./tabbed-steps";
import { type BuilderState, useBuilderState } from "./use-builder-state";
import { defaultsError, useHudDefaults } from "./use-defaults";
import { type FontFiles, useFontFiles } from "./use-font-files";

/** What the last step gets of the HUD being built. */
export interface FinishedHud {
	fonts: FontFiles;
	layout: HudLayout;
	/** Whether the step shows: where the steps are tabs, only one does. */
	shown: boolean;
}

/** The page's own last step. */
export interface LastStep {
	body: (hud: FinishedHud) => ReactNode;
	name: string;
}

/** The file of one of a layout's own fonts, by the font's id in it. */
export interface OpenFont {
	file: FontFile;
	id: string;
}

/** A HUD to go on with: its layout, and the files of its own fonts. */
export interface HudToOpen {
	fonts: readonly OpenFont[];
	layout: HudLayout;
}

export interface HudBuilderProps {
	last: LastStep;
	/** `open` is in the builder. */
	onOpened?: () => void;
	/** Replaces the layout in the builder, as one step of undo. */
	open?: HudToOpen;
	/** What to do about a server newer than this page, when it isn't a reload. */
	outdated?: string;
	saveLayout: (layout: HudLayout) => void;
	/** The steps are tabs next to the board (a window with a fixed height). */
	tabbed?: boolean;
	/** The page's own tools under the board. */
	tools?: (state: BuilderState) => ReactNode;
}

export function HudBuilder(props: HudBuilderProps) {
	const { last, outdated, tabbed } = props;
	const defaults = useHudDefaults();
	if (defaults.isPending) {
		return <HudWaiting last={last.name} tabbed={tabbed} />;
	}
	if (defaults.isError) {
		return (
			<DefaultsFailed
				busy={defaults.isFetching}
				onRetry={() => defaults.refetch()}
				text={defaultsError(defaults.error, outdated)}
			/>
		);
	}
	return <Builder defaults={defaults.data} {...props} />;
}

/** Puts the page's HUD in the builder once the kept one is read. */
function useOpened(
	state: BuilderState,
	fonts: FontFiles,
	open: HudToOpen | undefined,
	onOpened: (() => void) | undefined
) {
	const { load, loaded } = state;
	const { add } = fonts;
	useEffect(() => {
		if (!(loaded && open)) {
			return;
		}
		let live = true;
		// A font that can't be drawn is one the last step asks for again.
		Promise.allSettled(open.fonts.map(({ file, id }) => add(id, file))).then(
			() => {
				if (live) {
					load(open.layout);
					onOpened?.();
				}
			}
		);
		return () => {
			live = false;
		};
	}, [add, load, loaded, onOpened, open]);
}

function Builder({
	defaults,
	last,
	onOpened,
	open,
	saveLayout,
	tabbed = false,
	tools,
}: HudBuilderProps & { defaults: HudDefaults }) {
	const store = useMemo(() => browserLayoutStore(), []);
	const state = useBuilderState(store);
	const fonts = useFontFiles();
	useOpened(state, fonts, open, onOpened);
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
	// The part of the game HUD that TF2 keeps up under this screen. A
	// spectator's CSpectatorTargetID shows in code whatever hudlayout.res says.
	const underlay = useMemo(() => {
		if (screen !== "winpanel" && screen !== "mvm" && screen !== "spectator") {
			return;
		}
		const game = screenPanels(
			findScreen("game"),
			defaults,
			layout,
			ratioValue(layout.ratio)
		).filter((element) => staysUnder(screen, element.def.id));
		if (screen !== "spectator") {
			return game;
		}
		return game.map((element) => ({
			...element,
			style: { ...element.style, visible: true },
		}));
	}, [defaults, layout, screen]);
	if (!state.loaded) {
		return <HudWaiting last={last.name} tabbed={tabbed} />;
	}
	const start = (
		<StartStep defaults={defaults} saveLayout={saveLayout} state={state} />
	);
	const elementsStep = <ElementsStep elements={elements} state={state} />;
	const look = <LookStep fonts={fonts} state={state} />;
	const finish = (shown: boolean) => (
		<StepPanel n={LAST_STEP} title={last.name}>
			{last.body({ fonts, layout, shown })}
		</StepPanel>
	);
	return (
		<StepsAsTabs value={tabbed}>
			<div
				className={cn(
					"grid gap-5",
					tabbed
						? BUILDER_COLUMNS
						: "lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]"
				)}
			>
				<BoardPane
					elements={elements}
					state={state}
					tools={tools?.(state)}
					underlay={underlay}
				/>
				{tabbed ? (
					<TabbedSteps
						elements={elementsStep}
						finish={finish}
						last={last.name}
						look={look}
						picked={state.selected}
						start={start}
					/>
				) : (
					<div className="min-w-0 space-y-3">
						{start}
						{elementsStep}
						{look}
						{finish(true)}
					</div>
				)}
			</div>
		</StepsAsTabs>
	);
}
