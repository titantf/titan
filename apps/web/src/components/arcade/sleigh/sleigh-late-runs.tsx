"use client";

import { useMe } from "@/hooks/use-me";
import { useSleighSave } from "./use-sleigh-save";

const nothing = () => undefined;

/**
 * Sends the runs that still wait in this browser when the game has closed: a
 * run that was started in December counts for it after New Year too (#6063).
 * It shows nothing; a run that is saved says so in a toast.
 */
export function SleighLateRuns() {
	useSleighSave(Boolean(useMe().data), nothing);
	return null;
}
