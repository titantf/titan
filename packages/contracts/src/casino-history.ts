/**
 * Sort and filter choices of the casino history lists (Break the Safe,
 * lottery), shared by the API routes (which values are allowed) and the
 * site (the controls). Zod-free: the site imports it.
 */
import type { ListOption } from "./list-options";

/** Every history is numbered in play order: newest or oldest round first. */
export const HISTORY_SORTS = [
	{ label: "Newest first", value: "newest" },
	{ label: "Oldest first", value: "oldest" },
] as const satisfies readonly ListOption[];
export type HistorySort = (typeof HISTORY_SORTS)[number]["value"];
export const DEFAULT_HISTORY_SORT: HistorySort = "newest";

/** Lotteries the signed-in player won. */
export const WON_WHO = [
	{ label: "Won by me", value: "won" },
] as const satisfies readonly ListOption[];
export type WonWho = (typeof WON_WHO)[number]["value"];

/** How a Break the Safe round ended. */
export const SAFE_OUTCOMES = [
	{ label: "Opened", value: "unlocked" },
	{ label: "Exploded", value: "exploded" },
] as const satisfies readonly ListOption[];
export type SafeOutcome = (typeof SAFE_OUTCOMES)[number]["value"];
