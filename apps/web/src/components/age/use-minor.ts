"use client";

import { isMinor } from "@hype/contracts/age";

import { useMe } from "@/hooks/use-me";

/**
 * True for a signed-in player who said they are under 18: the casino, crates,
 * the arcade and card payments are hidden for them, not shown disabled.
 */
export function useIsMinor(): boolean {
	const { data: me } = useMe();
	return isMinor(me?.age?.bracket);
}
