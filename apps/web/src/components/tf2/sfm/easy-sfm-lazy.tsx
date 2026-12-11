"use client";

// Easy SFM's screen comes as its own chunk: the stage, the call sheet and the
// render tools are the heaviest page on the site, so the page's first load
// carries only the shell and the waiting fills (SfmWaiting) in their places.

import dynamic from "next/dynamic";

import { SfmWaiting } from "./sfm-waiting";

export const EasySfmLazy = dynamic(
	() => import("./easy-sfm").then((m) => m.EasySfm),
	{ loading: SfmWaiting, ssr: false }
);
