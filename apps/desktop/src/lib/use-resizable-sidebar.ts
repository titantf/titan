// Drag, keyboard and double-click handling for the sidebar's resize handle
// (components/sidebar-resize-handle.tsx). The saved width is read in the
// first render, so the sidebar paints at its saved width with no jump.
import type {
	KeyboardEvent as ReactKeyboardEvent,
	PointerEvent as ReactPointerEvent,
} from "react";
import { useCallback, useEffect, useRef, useState } from "react";

import {
	clampSidebarWidth,
	readSidebarWidth,
	SIDEBAR_DEFAULT,
	SIDEBAR_MIN,
	sidebarMaxFor,
	sidebarWidthForKey,
	writeSidebarWidth,
} from "./sidebar-width";

function storage(): Storage | null {
	try {
		return window.localStorage;
	} catch {
		return null;
	}
}

function useWindowWidth() {
	const [width, setWidth] = useState(() => window.innerWidth);
	useEffect(() => {
		const onResize = () => setWidth(window.innerWidth);
		window.addEventListener("resize", onResize);
		return () => window.removeEventListener("resize", onResize);
	}, []);
	return width;
}

export interface ResizableSidebar {
	dragging: boolean;
	handleProps: {
		"aria-valuemax": number;
		"aria-valuemin": number;
		"aria-valuenow": number;
		onDoubleClick: () => void;
		onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => void;
		onLostPointerCapture: () => void;
		onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
		onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
		onPointerUp: (event: ReactPointerEvent<HTMLElement>) => void;
	};
	width: number;
}

export function useResizableSidebar(): ResizableSidebar {
	const windowWidth = useWindowWidth();
	// The width the player chose; shown clamped to the current window, so a
	// smaller window narrows the sidebar without losing the choice.
	const [preferred, setPreferred] = useState(() => {
		const saved = storage();
		return saved ? readSidebarWidth(saved) : SIDEBAR_DEFAULT;
	});
	const [dragging, setDragging] = useState(false);
	const drag = useRef<{
		lastWidth: number;
		startWidth: number;
		startX: number;
	} | null>(null);
	const width = clampSidebarWidth(preferred, windowWidth);
	const max = sidebarMaxFor(windowWidth);

	const commit = useCallback((next: number) => {
		setPreferred(next);
		const saved = storage();
		if (saved) {
			writeSidebarWidth(saved, next);
		}
	}, []);

	// While dragging the whole window shows the resize cursor, so it does not
	// flicker when the pointer runs ahead of the handle.
	useEffect(() => {
		if (!dragging) {
			return;
		}
		const root = document.documentElement;
		root.dataset.sidebarResizing = "";
		return () => {
			delete root.dataset.sidebarResizing;
		};
	}, [dragging]);

	const endDrag = useCallback(() => {
		if (!drag.current) {
			return;
		}
		const next = drag.current.lastWidth;
		drag.current = null;
		setDragging(false);
		commit(next);
	}, [commit]);

	return {
		dragging,
		handleProps: {
			"aria-valuemax": max,
			"aria-valuemin": SIDEBAR_MIN,
			"aria-valuenow": width,
			onDoubleClick: () => commit(SIDEBAR_DEFAULT),
			onKeyDown: (event) => {
				const next = sidebarWidthForKey(event.key, event.shiftKey, width, max);
				if (next !== null) {
					event.preventDefault();
					commit(next);
				}
			},
			onLostPointerCapture: endDrag,
			onPointerDown: (event) => {
				if (event.button !== 0) {
					return;
				}
				event.preventDefault();
				event.currentTarget.setPointerCapture(event.pointerId);
				drag.current = {
					lastWidth: width,
					startWidth: width,
					startX: event.clientX,
				};
				setDragging(true);
			},
			onPointerMove: (event) => {
				if (!drag.current) {
					return;
				}
				const { startWidth, startX } = drag.current;
				const next = clampSidebarWidth(
					startWidth + event.clientX - startX,
					window.innerWidth
				);
				drag.current.lastWidth = next;
				setPreferred(next);
			},
			onPointerUp: (event) => {
				if (event.currentTarget.hasPointerCapture(event.pointerId)) {
					event.currentTarget.releasePointerCapture(event.pointerId);
				}
				endDrag();
			},
		},
		width,
	};
}
