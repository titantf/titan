"use client";

// The Statistics tab mounts only when it is opened, so its cards load as their
// own chunk then, not with every profile (#1459).

import { Skeleton } from "@hype/ui/components/skeleton";
import dynamic from "next/dynamic";

export const ProfileStatisticsLazy = dynamic(
	() => import("./profile-statistics").then((m) => m.ProfileStatistics),
	{ loading: () => <Skeleton className="h-40" /> }
);
