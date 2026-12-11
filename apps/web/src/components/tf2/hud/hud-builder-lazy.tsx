"use client";

// The HUD builder comes as its own chunk: the board draws every screen of
// the HUD, so the page's first load carries only the shell and the waiting
// fills (HudWaiting) in their places.

import dynamic from "next/dynamic";

import { HudWaiting } from "./hud-waiting";

export const HudBuilderLazy = dynamic(
	() => import("./hud-builder").then((m) => m.HudBuilder),
	{ loading: HudWaiting, ssr: false }
);
