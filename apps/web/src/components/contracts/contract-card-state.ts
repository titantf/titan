"use client";

/**
 * The moving parts of a contract card (contract-card.tsx): which contract
 * the card shows while a reroll turns it over, and when the "Complete" stamp
 * lands. Hooks only; the card draws them.
 */
import { useEffect, useRef, useState } from "react";

import { playSfx } from "@/lib/sfx";

import { fromContractCard } from "./adapters/daily-weekly";
import type { ContractCardData } from "./types";
import type { UnifiedContract } from "./unified";

/** Flip timings; contracts.css uses the same numbers. */
const FLIP_OUT_MS = 240;
const FLIP_IN_MS = 360;
/** When the stamp hits the paper in `ct-stamp-in`. */
const STAMP_HIT_MS = 230;

export const isUnified = (
	c: ContractCardData | UnifiedContract
): c is UnifiedContract => "source" in c;

/** Any card input as a UnifiedContract; a daily/weekly one never expires here. */
export function toUnified(
	contract: ContractCardData | UnifiedContract,
	canReroll: boolean
): UnifiedContract {
	if (isUnified(contract)) {
		return contract;
	}
	return {
		...fromContractCard(contract, {
			kind: "daily",
			rerollsLeft: canReroll ? 1 : 0,
			resetsAt: "",
		}),
		expiresAt: null,
	};
}

export type CardFlip = "out" | "in" | null;

/**
 * The contract on the card and the turn in progress. The card keeps showing
 * the old contract while it turns away; the new one is on the face that
 * turns back.
 */
export function useCardFlip(unified: UnifiedContract): {
	flip: CardFlip;
	view: UnifiedContract;
} {
	const [shown, setShown] = useState(unified);
	const [flip, setFlip] = useState<CardFlip>(null);
	if (unified.id !== shown.id && flip === null) {
		setFlip("out");
	}
	const view = unified.id === shown.id ? unified : shown;
	// The newest contract, read when the card is edge on (a parent that
	// rebuilds its objects on every render must not restart the turn).
	const latest = useRef(unified);
	latest.current = unified;

	useEffect(() => {
		if (flip === "out") {
			const t = setTimeout(() => {
				setShown(latest.current);
				setFlip("in");
			}, FLIP_OUT_MS);
			return () => clearTimeout(t);
		}
		if (flip === "in") {
			const t = setTimeout(() => setFlip(null), FLIP_IN_MS);
			return () => clearTimeout(t);
		}
	}, [flip]);

	return { flip, view };
}

export interface StampState {
	done: boolean;
	id: string;
	/** The stamp landed while the page was open (animate it, play the sound). */
	live: boolean;
	/** Counts live landings, so each one plays its sound once. */
	n: number;
}

/**
 * The "Complete" stamp: just there when the contract is done on load, landing
 * (with its sound) when it becomes done while the page is open.
 */
export function useStamp(view: UnifiedContract): StampState {
	const done = view.status === "done";
	const [stamp, setStamp] = useState<StampState>({
		done,
		id: view.id,
		live: false,
		n: 0,
	});
	if (stamp.id !== view.id) {
		setStamp({ done, id: view.id, live: false, n: stamp.n });
	} else if (stamp.done !== done) {
		setStamp({
			done,
			id: view.id,
			live: done,
			n: done ? stamp.n + 1 : stamp.n,
		});
	}

	// biome-ignore lint/correctness/useExhaustiveDependencies: once per landing
	useEffect(() => {
		if (stamp.n === 0 || !stamp.live) {
			return;
		}
		const t = setTimeout(() => playSfx("revealHigh"), STAMP_HIT_MS);
		return () => clearTimeout(t);
	}, [stamp.n]);

	return stamp;
}
