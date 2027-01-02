"use client";

// Changes of the preset list (#2024): add, rename, order, copy, shuffle and
// delete. What can be taken back says so with an Undo; the server keeps what
// was there.
import type {
	CopySlotBody,
	LoadoutPresetView,
	PresetMoment,
	PresetUndo,
	ShufflePool,
} from "@hype/contracts/loadout-presets";
import { classOfLayer } from "@hype/contracts/preset-ids";
import { api } from "@/lib/api-client";
import { instantView, useInstantSave } from "@/lib/instant-save";
import { toast } from "@/lib/toast";

import { presetTitle } from "./equip-words";
import {
	cleared,
	type PresetEdit,
	showEdit,
	showOrder,
	withoutPreset,
	withPreset,
} from "./preset-changes";
import type { LoadoutPresetsResponse } from "./types";
import { LOADOUT_KEY, usePresetName, useRefreshPresets } from "./use-loadout";

const PATH = "/api/inventory/loadout/presets";

/** For what its button waits for: the page changes once it is done. */
const later = (data: LoadoutPresetsResponse) => data;

const EDIT_VIEWS = [
	instantView<LoadoutPresetsResponse, PresetEdit, LoadoutPresetView>({
		queryKey: LOADOUT_KEY,
		// The server has the name as it is kept.
		saved: (data, vars, answer) => {
			const next = showEdit(data, vars);
			return {
				...next,
				presets: next.presets.map((one) => (one.id === vars.id ? answer : one)),
			};
		},
		show: showEdit,
	}),
];

/** Change the name, the classes, the locks or the shuffle of a preset. */
export function useEditPreset() {
	const refresh = useRefreshPresets();
	const nameOf = usePresetName();
	return useInstantSave<PresetEdit, LoadoutPresetView>({
		failed: ({ id }) => `${presetTitle(nameOf(id))} was not changed`,
		refresh,
		save: ({ change, id }) =>
			api.patch<LoadoutPresetView>(`${PATH}/${id}`, change),
		scope: LOADOUT_KEY,
		views: EDIT_VIEWS,
	});
}

const ORDER_VIEWS = [
	instantView<LoadoutPresetsResponse, number[]>({
		queryKey: LOADOUT_KEY,
		show: showOrder,
	}),
];

export function useOrderPresets() {
	const refresh = useRefreshPresets();
	return useInstantSave<number[], unknown>({
		failed: () => "Your presets were not moved",
		refresh,
		save: (ids) => api.put(`${PATH}/order`, { ids }),
		scope: LOADOUT_KEY,
		views: ORDER_VIEWS,
	});
}

const RANDOM_VIEWS = [
	instantView<LoadoutPresetsResponse, PresetMoment | null>({
		queryKey: LOADOUT_KEY,
		show: (data, randomPreset) => ({ ...data, randomPreset }),
	}),
];

/** Another preset at random on every spawn, round or map; null never. */
export function useRandomPreset() {
	const refresh = useRefreshPresets();
	return useInstantSave<PresetMoment | null, unknown>({
		failed: () => "The random preset was not changed",
		refresh,
		save: (when) => api.put(`${PATH}/random`, { when }),
		scope: LOADOUT_KEY,
		views: RANDOM_VIEWS,
	});
}

const NEW_VIEWS = [
	instantView<LoadoutPresetsResponse, number | null, LoadoutPresetView>({
		queryKey: LOADOUT_KEY,
		saved: (data, source, added) =>
			withPreset(data, added, source ?? undefined),
		show: later,
	}),
];

/** A new empty preset, or with a source one with the same in it. */
export function useNewPreset(onAdded: (id: number) => void) {
	const refresh = useRefreshPresets();
	return useInstantSave<number | null, LoadoutPresetView>({
		failed: () => "The preset was not added",
		onSaved: ({ id, name }) => {
			toast.success(`${presetTitle(name)} added`);
			onAdded(id);
		},
		refresh,
		save: (source) =>
			source === null
				? api.post<LoadoutPresetView>(PATH, {})
				: api.post<LoadoutPresetView>(`${PATH}/${source}/duplicate`, {}),
		scope: LOADOUT_KEY,
		views: NEW_VIEWS,
	});
}

const WAIT_VIEWS = [
	instantView<LoadoutPresetsResponse, unknown>({
		queryKey: LOADOUT_KEY,
		show: later,
	}),
];

/** Says what was done, with the Undo for it. */
function useUndoToast() {
	const refresh = useRefreshPresets();
	const undo = useInstantSave<string, unknown>({
		failed: () => "Your presets were not put back",
		onSaved: () => toast.success("Your presets are as they were before"),
		refresh,
		save: (undoId) => api.post(`${PATH}/undo`, { undoId }),
		scope: LOADOUT_KEY,
		views: WAIT_VIEWS,
	});
	return (text: string, { undoId }: PresetUndo) =>
		toast.success(text, {
			action: { label: "Undo", onClick: () => undo.mutate(undoId) },
		});
}

type Deleted = PresetUndo & { activePreset: number };

const DELETE_VIEWS = [
	instantView<LoadoutPresetsResponse, number, Deleted>({
		queryKey: LOADOUT_KEY,
		saved: (data, id, { activePreset }) =>
			withoutPreset(data, id, activePreset),
		show: later,
	}),
];

export function useDeletePreset(onDeleted: () => void) {
	const refresh = useRefreshPresets();
	const nameOf = usePresetName();
	const told = useUndoToast();
	return useInstantSave<number, Deleted>({
		failed: (id) => `${presetTitle(nameOf(id))} was not deleted`,
		onSaved: (answer, id) => {
			told(`${presetTitle(nameOf(id))} deleted`, answer);
			onDeleted();
		},
		refresh,
		save: (id) => api.delete<Deleted>(`${PATH}/${id}`),
		scope: LOADOUT_KEY,
		views: DELETE_VIEWS,
	});
}

const CLEAR_VIEWS = [
	instantView<LoadoutPresetsResponse, number, PresetUndo>({
		queryKey: LOADOUT_KEY,
		saved: cleared,
		show: later,
	}),
];

/** Empty a preset with all its classes, or one class of it. */
export function useClearPreset() {
	const refresh = useRefreshPresets();
	const nameOf = usePresetName();
	const told = useUndoToast();
	return useInstantSave<number, PresetUndo>({
		failed: (layer) => `${presetTitle(nameOf(layer))} was not cleared`,
		onSaved: (answer, layer) =>
			told(
				classOfLayer(layer) === 0
					? `${presetTitle(nameOf(layer))} cleared`
					: `The class's own picks in ${presetTitle(nameOf(layer))} cleared`,
				answer
			),
		refresh,
		save: (layer) => api.delete<PresetUndo>(`/api/inventory/loadout/${layer}`),
		scope: LOADOUT_KEY,
		views: CLEAR_VIEWS,
	});
}

export interface PresetCopy {
	from: number;
	to: number[];
	/** Where it went, in words: "Medic and Heavy". */
	what: string;
}

/** Copy a class to others, or a preset over others. */
export function useCopyPreset() {
	const refresh = useRefreshPresets();
	const told = useUndoToast();
	return useInstantSave<PresetCopy, PresetUndo>({
		failed: () => "Nothing was copied",
		onSaved: (answer, { what }) => told(`Copied to ${what}`, answer),
		refresh,
		save: ({ from, to }) => api.post<PresetUndo>(`${PATH}/copy`, { from, to }),
		scope: LOADOUT_KEY,
		views: WAIT_VIEWS,
	});
}

/** What one slot holds on other classes and presets, or off them (#7004). */
export function useCopySlot() {
	const refresh = useRefreshPresets();
	const told = useUndoToast();
	return useInstantSave<CopySlotBody & { done: string }, PresetUndo>({
		failed: () => "Nothing was changed",
		onSaved: (answer, { done }) => told(done, answer),
		refresh,
		save: ({ classes, from, presets, slot }) =>
			api.post<PresetUndo>(`${PATH}/slot`, { classes, from, presets, slot }),
		scope: LOADOUT_KEY,
		views: WAIT_VIEWS,
	});
}

export interface PresetShuffleNow {
	from: ShufflePool;
	/** The preset, or the layer of one class of it. */
	layer: number;
	/** Without them: every slot a shuffle may change. */
	slots?: number[];
}

type Shuffled = PresetUndo & { shuffled: number };

/** Put other items of the player in the slots. Locked slots stay. */
export function useShufflePreset() {
	const refresh = useRefreshPresets();
	const told = useUndoToast();
	return useInstantSave<PresetShuffleNow, Shuffled>({
		failed: () => "Nothing was shuffled",
		onSaved: (answer) =>
			told(
				answer.shuffled === 1
					? "1 slot shuffled"
					: `${answer.shuffled} slots shuffled`,
				answer
			),
		refresh,
		save: ({ from, layer, slots }) =>
			api.post<Shuffled>(`${PATH}/${layer}/shuffle`, { from, slots }),
		scope: LOADOUT_KEY,
		views: WAIT_VIEWS,
	});
}
