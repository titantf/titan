"use client";

// One way to save something safe to undo (#1533): equip, favourite, a switch.
// The screen changes on the tap, the save follows, and a save that fails puts
// the old data back and says why. Not for what spends, opens, crafts, trades
// or deletes: those keep a button that shows it is working.
import {
	hashKey,
	type QueryClient,
	type QueryKey,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";

import { errorMessage } from "@/lib/error-message";
import { toast } from "@/lib/toast";

type Change = (data: unknown) => unknown;

interface Shown {
	/** The data without the changes that are still being saved. */
	base: unknown;
	/** Changes on screen whose save has not ended, oldest first. */
	waiting: Change[];
}

const shownOf = new WeakMap<QueryClient, Map<string, Shown>>();

/**
 * Draw `change` on the cached data of `queryKey` now. Call the returned
 * function once when the save ends: with the change the server confirmed, or
 * with nothing to take it back. Other changes still being saved stay on
 * screen either way.
 */
export function showNow(
	client: QueryClient,
	queryKey: QueryKey,
	change: Change
): (saved?: Change) => void {
	const base = client.getQueryData(queryKey);
	if (base === undefined) {
		return () => undefined;
	}
	const all = shownOf.get(client) ?? new Map<string, Shown>();
	shownOf.set(client, all);
	const id = hashKey(queryKey);
	const shown = all.get(id) ?? { base, waiting: [] };
	all.set(id, shown);
	const draw = () =>
		client.setQueryData(
			queryKey,
			shown.waiting.reduce((data, next) => next(data), shown.base)
		);
	shown.waiting.push(change);
	draw();
	return (saved) => {
		shown.waiting.splice(shown.waiting.indexOf(change), 1);
		shown.base = saved ? saved(shown.base) : shown.base;
		if (shown.waiting.length === 0) {
			all.delete(id);
		}
		draw();
	};
}

/** What one cached query shows of a save. */
export interface InstantView<Vars, Result> {
	queryKey: QueryKey;
	/** Once saved, when the answer knows more than `show` did. */
	saved?: (data: unknown, vars: Vars, result: Result) => unknown;
	show: (data: unknown, vars: Vars) => unknown;
}

/** An `InstantView` written with the type of the query's data. */
export const instantView = <Data, Vars, Result = unknown>(view: {
	queryKey: QueryKey;
	saved?: (data: Data, vars: Vars, result: Result) => Data;
	show: (data: Data, vars: Vars) => Data;
}) => view as InstantView<Vars, Result>;

/** After this long the player is told that the server is slow. */
const SLOW_MS = 5000;

interface Saving<Result, Vars> {
	ends: { end: (saved?: Change) => void; view: InstantView<Vars, Result> }[];
	slow: ReturnType<typeof setTimeout>;
}

/**
 * Show a change at once and save it. Saves with the same `scope` are sent
 * one after the other in the order of the taps, so a quick second tap is
 * neither lost nor overtaken; `refresh` runs once, after the last of them.
 *
 * `save` must take everything it needs from its variables: the component may
 * show something else, or be gone, by the time a waiting save is sent.
 */
export function useInstantSave<Vars, Result>({
	failed,
	onSaved,
	refresh,
	save,
	scope,
	views,
}: {
	/** Title of the message when the save failed; the reason follows it. */
	failed: (vars: Vars) => string;
	onSaved?: (result: Result, vars: Vars) => void;
	/** Reload what the save changed. Nothing waits for it. */
	refresh: () => void;
	save: (vars: Vars) => Promise<Result>;
	scope: QueryKey;
	views: readonly InstantView<Vars, Result>[];
}) {
	const client = useQueryClient();
	const mutationKey = ["instant-save", ...scope];
	return useMutation<Result, Error, Vars, Saving<Result, Vars>>({
		mutationFn: save,
		mutationKey,
		onError: (error, vars, context) => {
			for (const { end } of context?.ends ?? []) {
				end();
			}
			toast.error(failed(vars), { description: errorMessage(error) });
		},
		onMutate: async (vars) => {
			const slow = setTimeout(
				() =>
					toast.info("The server is slow", {
						description: "Your change is still being saved.",
						id: hashKey(mutationKey),
					}),
				SLOW_MS
			);
			// A read on its way would draw the old data over the change. One
			// that has shown nothing yet goes on.
			const known = views.filter(
				(view) => client.getQueryData(view.queryKey) !== undefined
			);
			await Promise.all(
				known.map(({ queryKey }) => client.cancelQueries({ queryKey }))
			);
			return {
				ends: known.map((view) => ({
					end: showNow(client, view.queryKey, (data) => view.show(data, vars)),
					view,
				})),
				slow,
			};
		},
		onSettled: (_result, _error, _vars, context) => {
			clearTimeout(context?.slow);
			// This one still counts: 1 means that no other save waits.
			if (client.isMutating({ mutationKey }) <= 1) {
				refresh();
			}
		},
		onSuccess: (result, vars, context) => {
			for (const { end, view } of context.ends) {
				end((data) =>
					view.saved ? view.saved(data, vars, result) : view.show(data, vars)
				);
			}
			onSaved?.(result, vars);
		},
		scope: { id: hashKey(mutationKey) },
	});
}
