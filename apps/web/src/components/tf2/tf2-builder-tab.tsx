"use client";

import dynamic from "next/dynamic";

/**
 * Loadout's TF2 tab: the builder as a chunk of its own, so the Titan tab (the
 * page's default) does not download it. The server still draws it.
 */
export const Tf2BuilderTab = dynamic(() =>
	import("./tf2-builder").then((m) => m.Tf2Builder)
);
