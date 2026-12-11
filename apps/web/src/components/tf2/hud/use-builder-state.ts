"use client";

// The builder's working state: the layout with its undo history, kept in a
// HudLayoutStore between visits; the screen on show, the picked panel, the
// moment the preview shows and whether the grid is on.

import type { HudLayout, ScreenId } from "@hype/tf-hud";
import { useCallback, useEffect, useState } from "react";
import type { Target } from "@/lib/tf2/hud/layout";
import { emptyLayout } from "@/lib/tf2/hud/layout";
import type { PreviewState } from "@/lib/tf2/hud/moment";
import { START_STATE } from "@/lib/tf2/hud/moment";
import type { HudLayoutStore } from "@/lib/tf2/hud/store";

import { useHistory } from "./use-history";

export type Edit = (layout: HudLayout) => HudLayout;

export function useBuilderState(store: HudLayoutStore) {
	const history = useHistory<HudLayout>(() => emptyLayout());
	const [loaded, setLoaded] = useState(false);
	const [screen, setScreen] = useState<ScreenId>("game");
	const [selected, setSelected] = useState<Target | undefined>();
	const [preview, setPreview] = useState<PreviewState>(START_STATE);
	const [grid, setGrid] = useState(true);
	const { reset, set } = history;

	// The kept layout is read once, after the first paint.
	useEffect(() => {
		let live = true;
		store.load().then((kept) => {
			if (!live) {
				return;
			}
			if (kept) {
				reset(kept);
			}
			setLoaded(true);
		});
		return () => {
			live = false;
		};
	}, [reset, store]);

	useEffect(() => {
		if (loaded) {
			store.save(history.value);
		}
	}, [history.value, loaded, store]);

	/** One change of the layout, one step of undo. */
	const edit = useCallback((change: Edit) => set(change), [set]);

	/** Replaces the layout (a preset, a file) as one step of undo. */
	const load = useCallback(
		(layout: HudLayout) => {
			set(() => layout);
			setSelected(undefined);
		},
		[set]
	);

	const pickScreen = useCallback((id: ScreenId) => {
		setScreen(id);
		setSelected(undefined);
	}, []);

	return {
		edit,
		grid,
		history,
		layout: history.value,
		load,
		loaded,
		pickScreen,
		preview,
		screen,
		select: setSelected,
		selected,
		setGrid,
		setPreview,
	};
}

export type BuilderState = ReturnType<typeof useBuilderState>;
