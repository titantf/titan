"use client";

import { Skeleton } from "@hype/ui/components/skeleton";
import dynamic from "next/dynamic";
import { type ComponentProps, Suspense } from "react";

import type { ServerLobby } from "./server-lobby";

// /servers/[slug] is a region's Play page or one server's page. The Play view
// is big, and a server's page never shows it, so it is no part of the route's
// first load (the pages' size limit, titantf/titan#966).
const Later = dynamic(() =>
	import("./server-lobby").then((m) => m.ServerLobby)
);

/** `ServerLobby` for a route that shows it on some of its pages only. */
export function ServerLobbyLater(props: ComponentProps<typeof ServerLobby>) {
	return (
		<Suspense
			fallback={
				<Skeleton className="h-[64vh] min-h-[32rem] w-full rounded-3xl" />
			}
		>
			<Later {...props} />
		</Suspense>
	);
}
