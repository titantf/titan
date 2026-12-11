"use client";

import type { RefCallback } from "react";
import { useCallback } from "react";

/**
 * Makes an element a drop target for one file. Dropping is a mouse extra: the
 * file input or button inside the element stays the way in for the keyboard,
 * so the listeners sit on the element itself rather than giving a static
 * element pointer handlers in JSX. `onOver` says when a drag is over it.
 */
export function useFileDrop<T extends HTMLElement>(
	onFile: (file: File | undefined) => void,
	onOver?: (over: boolean) => void
): RefCallback<T> {
	return useCallback(
		(node: T | null) => {
			if (!node) {
				return;
			}
			const over = (event: DragEvent) => {
				event.preventDefault();
				onOver?.(true);
			};
			const leave = () => onOver?.(false);
			const drop = (event: DragEvent) => {
				event.preventDefault();
				onOver?.(false);
				const [file] = event.dataTransfer?.files ?? [];
				onFile(file);
			};
			node.addEventListener("dragover", over);
			node.addEventListener("dragleave", leave);
			node.addEventListener("drop", drop);
			return () => {
				node.removeEventListener("dragover", over);
				node.removeEventListener("dragleave", leave);
				node.removeEventListener("drop", drop);
			};
		},
		[onFile, onOver]
	);
}
