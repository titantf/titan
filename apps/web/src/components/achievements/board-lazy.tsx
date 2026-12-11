"use client";

// The Achievements tab mounts only when it is opened, so the board (coins,
// patches, the struck toasts) loads as its own chunk then, not with the
// profile's first load.

import { Skeleton } from "@hype/ui/components/skeleton";
import dynamic from "next/dynamic";

export const AchievementsBoardLazy = dynamic(
	() => import("./board").then((m) => m.AchievementsBoard),
	{ loading: () => <Skeleton className="h-40" /> }
);
