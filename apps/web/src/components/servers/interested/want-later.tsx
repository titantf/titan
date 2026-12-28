"use client";

import dynamic from "next/dynamic";
import { type ComponentProps, Suspense } from "react";

import type { WantBlock as WantBlockNow } from "@/components/servers/interested/want-block";
import { WantLoading } from "@/components/servers/interested/want-loading";

import type { ContractWant as ContractWantNow } from "./contract-want";

// The button brings the party, queue and challenge code and the players'
// pictures and badges, so it comes after the first load (the pages' size
// limit, titantf/titan#966). Pages take it from here, not from the two files.
const LaterContract = dynamic(() =>
	import("./contract-want").then((m) => m.ContractWant)
);
const LaterBlock = dynamic(() =>
	import("@/components/servers/interested/want-block").then((m) => m.WantBlock)
);

/** "I want to play this" on a contract; nothing on one without tasks. */
export function ContractWant(props: ComponentProps<typeof ContractWantNow>) {
	return props.contract.tasks.length === 0 ? null : (
		<Suspense
			fallback={<WantLoading className={props.className} look="contract" />}
		>
			<LaterContract {...props} />
		</Suspense>
	);
}

/**
 * "I want to play this" on the page of a server, playlist, map or mission.
 * Known to be not available, it holds no place: given up later, the page
 * below it moved up (#3564).
 */
export function WantBlock(props: ComponentProps<typeof WantBlockNow>) {
	return props.initial?.available === false ? null : (
		<Suspense
			fallback={
				<WantLoading
					className={props.className}
					look={props.look === "lobby" ? "lobby" : "page"}
				/>
			}
		>
			<LaterBlock {...props} />
		</Suspense>
	);
}
