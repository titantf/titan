"use client";

// The rows of a page that is not about servers (a map, a mission, a sponsor's
// profile): in the page's HTML as before, their code in a chunk of its own.

import { Skeleton } from "@hype/ui/components/skeleton";
import dynamic from "next/dynamic";

export const ServerTableLazy = dynamic(
	() => import("./server-table").then((m) => m.ServerTable),
	{ loading: () => <Skeleton className="h-16 w-full rounded-2xl" /> }
);
