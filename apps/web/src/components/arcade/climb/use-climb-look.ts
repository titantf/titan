"use client";

import type { ClimbLook } from "@hype/contracts/climb";
import { useCallback, useEffect, useRef, useState } from "react";

import { fetchLook, saveLook } from "./climb-api";
import { DEFAULT_LOOK, readLook, writeLook } from "./climb-storage";

/** A burst of picks is saved once, after the last. */
const SAVE_AFTER_MS = 700;

/**
 * The class and team the player climbs as. Kept in this browser always;
 * signed in, also on the account: read once on load (unless the player
 * already picked something) and saved after each pick. Without the API the
 * picker works the same, only the account copy is missed.
 */
export function useClimbLook(signedIn: boolean) {
	const [look, setLook] = useState<ClimbLook>(DEFAULT_LOOK);
	const current = useRef(look);
	const picked = useRef(false);
	const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

	useEffect(() => {
		const local = readLook();
		current.current = local;
		setLook(local);
	}, []);

	useEffect(() => {
		if (!signedIn) {
			return;
		}
		let live = true;
		fetchLook()
			.then((saved) => {
				if (live && saved && !picked.current) {
					current.current = saved;
					writeLook(saved);
					setLook(saved);
				}
			})
			.catch(() => undefined);
		return () => {
			live = false;
		};
	}, [signedIn]);

	// Leaving the page with a save still waiting sends it now.
	useEffect(
		() => () => {
			if (saveTimer.current) {
				clearTimeout(saveTimer.current);
				saveLook(current.current).catch(() => undefined);
			}
		},
		[]
	);

	const pick = useCallback(
		(change: Partial<ClimbLook>) => {
			const next = { ...current.current, ...change };
			picked.current = true;
			current.current = next;
			writeLook(next);
			setLook(next);
			if (!signedIn) {
				return;
			}
			if (saveTimer.current) {
				clearTimeout(saveTimer.current);
			}
			saveTimer.current = setTimeout(() => {
				saveTimer.current = null;
				saveLook(current.current).catch(() => undefined);
			}, SAVE_AFTER_MS);
		},
		[signedIn]
	);

	return { look, pick };
}
