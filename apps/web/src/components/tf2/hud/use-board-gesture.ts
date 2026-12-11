"use client";

// Picking, dragging and resizing on the board with the pointer. A press on
// an element picks it; once an element is picked, a press on one of its
// parts picks the part. Dragging moves what was pressed, a handle resizes
// the picked panel, and the whole drag is one step of undo: the layout is
// previewed while the pointer moves and kept when it lets go.

import type { HudLayout, PlacementChange } from "@hype/tf-hud";
import type { PointerEvent, RefObject } from "react";
import { useLayoutEffect, useRef } from "react";
import type { BoardElement } from "@/lib/tf2/hud/frames";
import { findPanel } from "@/lib/tf2/hud/frames";
import type { Extent } from "@/lib/tf2/hud/geometry";
import type { Target } from "@/lib/tf2/hud/layout";
import { sameTarget, setPlacement } from "@/lib/tf2/hud/layout";
import {
	edgesOf,
	GRID_STEP,
	movePlacement,
	resizePlacement,
} from "@/lib/tf2/hud/placing";

import type { BoardHandlers } from "./board";

/** Pointer travel, in pixels, before a press becomes a drag. */
const DRAG_START = 3;

export interface GestureOptions {
	board: RefObject<HTMLElement | null>;
	elements: readonly BoardElement[];
	extent: Extent;
	grid: boolean;
	layout: HudLayout;
	/** Ends a drag: the previewed layout becomes one step. */
	onCommit: () => void;
	onPick: (target: Target) => void;
	/** Shows a layout while the pointer drags. */
	onPreview: (layout: HudLayout) => void;
	selected: Target | undefined;
}

interface Drag {
	base: HudLayout;
	change: (dx: number, dy: number) => PlacementChange;
	moved: boolean;
	pointer: number;
	startX: number;
	startY: number;
	target: Target;
	unit: number;
}

/** What a press on the board points at. */
function pressedTarget(
	element: Element,
	selected: Target | undefined
): { edges?: string; target: Target } | undefined {
	const handle = element.closest<HTMLElement>("[data-edges]");
	if (handle && selected) {
		return { edges: handle.dataset.edges, target: selected };
	}
	const box = element.closest<HTMLElement>("[data-element]");
	const id = box?.dataset.element;
	const screen = box?.dataset.screen;
	if (!(id && screen)) {
		return;
	}
	const base = { element: id, screen } as Target;
	const part = element.closest<HTMLElement>("[data-part]")?.dataset.part;
	const open = selected?.element === id && selected.screen === base.screen;
	return { target: part && open ? { ...base, part } : base };
}

export function useBoardGesture(options: GestureOptions): BoardHandlers {
	const drag = useRef<Drag | null>(null);
	const live = useRef(options);
	useLayoutEffect(() => {
		live.current = options;
	});

	function onPointerDown(event: PointerEvent<HTMLElement>) {
		if (event.button !== 0) {
			return;
		}
		const { board, elements, extent, grid, layout, onPick, selected } =
			live.current;
		const pressed = pressedTarget(event.target as Element, selected);
		const panel = pressed && findPanel(elements, pressed.target);
		const width = board.current?.getBoundingClientRect().width ?? 0;
		if (!(pressed && panel && width > 0)) {
			return;
		}
		event.preventDefault();
		if (!sameTarget(pressed.target, selected)) {
			onPick(pressed.target);
		}
		const step = grid ? GRID_STEP : 1;
		const edges = pressed.edges ? edgesOf(pressed.edges) : undefined;
		drag.current = {
			base: layout,
			change: edges
				? (dx, dy) => resizePlacement(panel, edges, dx, dy, step)
				: (dx, dy) => movePlacement(panel, dx, dy, step),
			moved: false,
			pointer: event.pointerId,
			startX: event.clientX,
			startY: event.clientY,
			target: pressed.target,
			unit: width / extent.wide,
		};
		event.currentTarget.setPointerCapture(event.pointerId);
	}

	function onPointerMove(event: PointerEvent<HTMLElement>) {
		const { current } = drag;
		if (!current || current.pointer !== event.pointerId) {
			return;
		}
		const x = event.clientX - current.startX;
		const y = event.clientY - current.startY;
		if (!current.moved && Math.hypot(x, y) < DRAG_START) {
			return;
		}
		current.moved = true;
		const change = current.change(x / current.unit, y / current.unit);
		live.current.onPreview(setPlacement(current.base, current.target, change));
	}

	function onPointerUp(event: PointerEvent<HTMLElement>) {
		const { current } = drag;
		if (!current || current.pointer !== event.pointerId) {
			return;
		}
		drag.current = null;
		if (current.moved) {
			live.current.onCommit();
		}
	}

	return {
		onPointerCancel: onPointerUp,
		onPointerDown,
		onPointerMove,
		onPointerUp,
	};
}
