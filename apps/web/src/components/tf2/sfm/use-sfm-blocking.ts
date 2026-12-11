"use client";

// Blocking a scene by hand on the stage itself: press the merc and drag him
// over the floor, turn him or his head, or tap a spot of the floor twice to
// send him there. A drag on the set swings the film's camera and the wheel
// zooms it; "Look around" steps out of it to look round the set without
// changing the film. The stage moves at once; the screen is told what
// ended up where and keeps it.

import type {
	EditTool,
	SceneEditor,
	SceneGaze,
	SfmStage,
	Shot,
	ViewId,
} from "@hype/tf-stage";
import { createSceneEditor } from "@hype/tf-stage";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Mark } from "./sfm-mark";
import { LEAD } from "./sfm-mark";

/** How far a press may move and still be a tap, in pixels. */
const TAP_SLOP = 6;
/** Two taps this close in time and place are a double tap. */
const DOUBLE_MS = 350;
const DOUBLE_PX = 28;

interface Tap {
	at: number;
	x: number;
	y: number;
}

function near(a: { x: number; y: number }, b: Tap, within: number): boolean {
	return Math.hypot(a.x - b.x, a.y - b.y) <= within;
}

/** Moves or turns him on the stage; false while he is not on it (no scene
 * yet, or his class did not build). */
function place(
	stage: SfmStage,
	change: Partial<Mark>,
	reframe: boolean
): boolean {
	try {
		stage.place(LEAD, change, { reframe });
		return true;
	} catch {
		return false;
	}
}

/** The merc's mark as the stage has it now, or null with no scene. */
function markNow(stage: SfmStage): Mark | null {
	const merc = stage.scene?.mercs.find((entry) => entry.id === LEAD);
	return merc ? { facing: merc.facing, position: [...merc.position] } : null;
}

/**
 * Listens for a double tap on the stage's floor (not on the merc, whose
 * presses the scene editor takes) and calls `onSpot` with the canvas point.
 */
function watchDoubleTap(
	canvas: HTMLCanvasElement,
	onSpot: (clientX: number, clientY: number) => void
): () => void {
	let down: Tap | null = null;
	let last: Tap | null = null;
	const onDown = (event: PointerEvent) => {
		const first = event.isPrimary && event.button === 0;
		down = first
			? { at: event.timeStamp, x: event.clientX, y: event.clientY }
			: null;
	};
	const onUp = (event: PointerEvent) => {
		const point = { x: event.clientX, y: event.clientY };
		const tapped = down !== null && near(point, down, TAP_SLOP);
		down = null;
		if (!tapped) {
			last = null;
			return;
		}
		if (
			last &&
			event.timeStamp - last.at <= DOUBLE_MS &&
			near(point, last, DOUBLE_PX)
		) {
			last = null;
			onSpot(point.x, point.y);
			return;
		}
		last = { ...point, at: event.timeStamp };
	};
	const onCancel = () => {
		down = null;
		last = null;
	};
	canvas.addEventListener("pointerdown", onDown);
	canvas.addEventListener("pointerup", onUp);
	canvas.addEventListener("pointercancel", onCancel);
	return () => {
		canvas.removeEventListener("pointerdown", onDown);
		canvas.removeEventListener("pointerup", onUp);
		canvas.removeEventListener("pointercancel", onCancel);
	};
}

export interface BlockingEvents {
	/** His head was turned by hand and let go there. */
	onGaze: (gaze: SceneGaze) => void;
	/** He was moved or turned on the stage and left there. */
	onMark: (mark: Mark) => void;
	/** The film's camera was swung or zoomed on the stage and let go. */
	onShot: (shot: Shot) => void;
}

export interface Blocking {
	/** Has him look somewhere at once (null: where his clip looks). */
	look: (gaze: SceneGaze | null) => void;
	/** What a plain drag on him does: move him, or turn his head. */
	setTool: (tool: EditTool) => void;
	/** Looks through the film's camera, or round the set with a free one. */
	setView: (view: ViewId) => void;
	tool: EditTool;
	/** Turns him to `facing` at once. `done` keeps it: pass false while a
	 * dial is still being dragged, true when it is let go. */
	turn: (facing: number, done: boolean) => void;
	view: ViewId;
}

export function useBlocking(
	stage: SfmStage | null,
	events: BlockingEvents
): Blocking {
	const [view, setViewState] = useState<ViewId>("shot");
	const [tool, setToolState] = useState<EditTool>("move");
	const editorRef = useRef<SceneEditor | null>(null);
	// The latest handlers and view, without wiring the stage again.
	const handlers = useRef(events);
	const viewRef = useRef<ViewId>("shot");
	useEffect(() => {
		handlers.current = events;
	});

	useEffect(() => {
		if (!stage) {
			return;
		}
		setViewState(stage.view);
		viewRef.current = stage.view;
		const editor = createSceneEditor(
			stage,
			stage.canvas,
			{
				onGaze: (_id, gaze) => handlers.current.onGaze(gaze),
				onPlace: (_id, position, facing) =>
					handlers.current.onMark({ facing, position }),
				// A call sheet films one merc, and he stays.
				onRemove: () => undefined,
				onSelect: () => undefined,
				// Only the film's camera is kept; looking round changes nothing.
				onShot: (shot) => {
					if (viewRef.current === "shot") {
						handlers.current.onShot(shot);
					}
				},
			},
			{ camera: true, tool: "move" }
		);
		editorRef.current = editor;
		setToolState("move");
		const unwatch = watchDoubleTap(stage.canvas, (x, y) => {
			const floor = stage.groundAt(x, y);
			if (
				!floor ||
				stage.pick(x, y) ||
				!place(stage, { position: floor }, true)
			) {
				return;
			}
			stage.select(LEAD);
			const mark = markNow(stage);
			if (mark) {
				handlers.current.onMark(mark);
			}
		});
		return () => {
			unwatch();
			editor.dispose();
			editorRef.current = null;
		};
	}, [stage]);

	const setView = useCallback(
		(next: ViewId) => {
			stage?.setView(next);
			viewRef.current = next;
			setViewState(next);
		},
		[stage]
	);

	const setTool = useCallback((next: EditTool) => {
		editorRef.current?.setTool(next);
		setToolState(next);
	}, []);

	const look = useCallback(
		(gaze: SceneGaze | null) => {
			try {
				stage?.gaze(LEAD, gaze);
			} catch {
				// He is not on the stage yet; the scene brings the gaze along.
			}
		},
		[stage]
	);

	const turn = useCallback(
		(facing: number, done: boolean) => {
			if (!stage || place(stage, { facing }, false) === false) {
				return;
			}
			const mark = done ? markNow(stage) : null;
			if (mark) {
				handlers.current.onMark(mark);
			}
		},
		[stage]
	);

	return { look, setTool, setView, tool, turn, view: stage ? view : "shot" };
}
