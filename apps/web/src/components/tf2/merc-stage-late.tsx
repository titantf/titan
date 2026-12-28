"use client";

// The 3D stage (merc-stage-view.tsx and the stage code it drives) as a chunk
// of its own: it only ever draws in the browser, after the page is up. Until
// it is in, the place shows what it shows while the merc loads.
//
// When its file does not load, the stage says "failed", the same as for a
// merc that cannot be drawn: the place shows its picture, and the page around
// it stays (#3456).

import dynamic from "next/dynamic";
import { useEffect } from "react";
import { optionalPart } from "@/lib/optional-part";
import type { MercStageState } from "./merc-stage-view";

/** In place of the stage without its code. */
export function NoMercStage({
	onState,
}: {
	onState: (state: MercStageState) => void;
}) {
	// Once: `onState` can be a new function on every render.
	// biome-ignore lint/correctness/useExhaustiveDependencies: said once
	useEffect(() => onState("failed"), []);
	return null;
}

export const MercStageView = dynamic(
	() =>
		optionalPart(
			import("./merc-stage-view").then((m) => m.MercStageView),
			NoMercStage
		),
	{ loading: () => null, ssr: false }
);
