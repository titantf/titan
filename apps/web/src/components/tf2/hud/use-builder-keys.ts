"use client";

// Listens for the builder's keys on the window while the builder is open
// (lib/tf2/hud/keys.ts says what each key does). Keys typed into a field
// stay with the field.

import { useEffect, useRef } from "react";
import type { BuilderKeys } from "@/lib/tf2/hud/keys";
import { handleBuilderKey } from "@/lib/tf2/hud/keys";

/** Fields keep every key typed into them. */
const FIELDS =
	"input:not([type=checkbox]):not([type=radio]), textarea, select, [contenteditable=true]";
/** Controls that move their own focus with the arrow keys keep the arrows. */
const ARROW_WIDGETS =
	"[role=tablist] *, [role=menu] *, [role=listbox] *, [data-slot=toggle-group] *";

function ownKey(event: KeyboardEvent): boolean {
	const { target } = event;
	if (!(target instanceof HTMLElement)) {
		return false;
	}
	return (
		target.matches(FIELDS) ||
		(event.key.startsWith("Arrow") && target.matches(ARROW_WIDGETS))
	);
}

export function useBuilderKeys(keys: BuilderKeys): void {
	const live = useRef(keys);
	useEffect(() => {
		live.current = keys;
	});

	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (ownKey(event)) {
				return;
			}
			if (handleBuilderKey(event, live.current)) {
				event.preventDefault();
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, []);
}
