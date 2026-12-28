"use client";

import type { InterestedState } from "@hype/contracts/interested";
import {
	type InterestedTarget,
	interestedKey,
} from "@hype/contracts/interested-limits";
import { cn } from "@hype/ui/lib/utils";

import { InterestedPeople } from "./interested-people";
import { useInterested } from "./use-interested";
import { WantButton, type WantLook } from "./want-button";
import { WantLoading } from "./want-loading";

/** The button with who wants it and how many are missing beside it. */
export function WantLine({
	className,
	look = "page",
	state,
}: {
	className?: string;
	look?: WantLook;
	state: InterestedState;
}) {
	return look === "lobby" ? (
		<div className={cn("mt-2", className)}>
			<WantButton look="lobby" state={state} />
			<InterestedPeople
				className="mt-1 w-full justify-center"
				look="lobby"
				state={state}
			/>
		</div>
	) : (
		<div className={cn("flex flex-wrap items-center gap-2.5", className)}>
			<WantButton state={state} />
			<InterestedPeople state={state} />
		</div>
	);
}

/**
 * "I want to play this" (#1922, #2202) on the page of a server, a playlist, a
 * map, a mission or a record. Nothing shows when none of our servers can run
 * it.
 */
export function WantBlock({
	className,
	initial,
	look = "page",
	target,
}: {
	className?: string;
	/** The answer the page read for the first paint; without it, a skeleton. */
	initial?: InterestedState | undefined;
	look?: WantLook;
	target: InterestedTarget;
}) {
	const { data: state, isPending } = useInterested(
		interestedKey(target),
		initial
	);
	if (isPending) {
		return (
			<WantLoading
				className={className}
				look={look === "lobby" ? look : "page"}
			/>
		);
	}
	return state?.available ? (
		<WantLine className={className} look={look} state={state} />
	) : null;
}
