// Sort and filter query parameters of list routes. An unknown or missing
// value falls back (a default order, or no filter) instead of failing the
// request, so an old or edited link still shows the list.
import {
	DEFAULT_HISTORY_SORT,
	HISTORY_SORTS,
} from "@hype/contracts/casino-history";
import { optionValues } from "@hype/contracts/list-options";
import { z } from "zod";

const known = <V extends string>(values: readonly V[], value: unknown) =>
	values.find((v) => v === value);

/** `?sort=` among `values`, else `fallback`. */
export const listSort = <V extends string>(values: readonly V[], fallback: V) =>
	z
		.string()
		.max(64)
		.optional()
		.catch(undefined)
		.transform((v): V => known(values, v) ?? fallback);

/** One optional filter among `values` (undefined when absent or unknown). */
export const listFilter = <V extends string>(values: readonly V[]) =>
	z
		.string()
		.max(64)
		.optional()
		.catch(undefined)
		.transform((v): V | undefined => known(values, v));

/** Newest or oldest round first (casino histories). */
export const historySort = listSort(
	optionValues(HISTORY_SORTS),
	DEFAULT_HISTORY_SORT
);
