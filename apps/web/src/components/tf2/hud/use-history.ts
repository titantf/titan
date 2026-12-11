"use client";

// Undo and redo over one value in React, on the plain timeline functions of
// lib/tf2/hud/timeline.ts.

import { useCallback, useState } from "react";
import type { Timeline } from "@/lib/tf2/hud/timeline";
import {
	commitGesture,
	previewTo,
	redoStep,
	startTimeline,
	stepTo,
	undoStep,
} from "@/lib/tf2/hud/timeline";

export interface History<T> {
	canRedo: boolean;
	canUndo: boolean;
	/** Ends a gesture: one step back to where it started, if anything changed. */
	commit: () => void;
	/** Shows a value during a gesture without making a step. */
	preview: (next: T) => void;
	redo: () => void;
	/** Replaces the whole timeline: nothing to undo or redo after it. */
	reset: (value: T) => void;
	/** Makes a step from the current value. */
	set: (change: (current: T) => T) => void;
	undo: () => void;
	value: T;
}

export function useHistory<T>(initial: () => T): History<T> {
	const [timeline, setTimeline] = useState<Timeline<T>>(() =>
		startTimeline(initial())
	);

	const set = useCallback((change: (current: T) => T) => {
		setTimeline((current) => stepTo(current, change(current.present)));
	}, []);
	const reset = useCallback((value: T) => {
		setTimeline(startTimeline(value));
	}, []);
	const preview = useCallback((next: T) => {
		setTimeline((current) => previewTo(current, next));
	}, []);
	const commit = useCallback(() => setTimeline(commitGesture), []);
	const undo = useCallback(() => setTimeline(undoStep), []);
	const redo = useCallback(() => setTimeline(redoStep), []);

	return {
		canRedo: timeline.future.length > 0,
		canUndo: timeline.past.length > 0,
		commit,
		preview,
		redo,
		reset,
		set,
		undo,
		value: timeline.present,
	};
}
