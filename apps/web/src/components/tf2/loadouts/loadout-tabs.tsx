"use client";

import dynamic from "next/dynamic";

/*
 * Browse and My loadouts as chunks of their own, like the builder
 * (tf2-builder-tab.tsx): the view a link opens is the only one downloaded.
 * The server still draws it.
 */
export const LoadoutBrowseTab = dynamic(() =>
	import("./loadout-browse").then((m) => m.LoadoutBrowse)
);
export const MyLoadoutsTab = dynamic(() =>
	import("./my-loadouts").then((m) => m.MyLoadouts)
);
