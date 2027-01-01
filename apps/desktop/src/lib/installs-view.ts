// What the player opened, filtered and searched on the Installations page. Kept
// for as long as the app runs, so it is all there after a visit to another page;
// the filter is there after a restart too.
import { useSyncExternalStore } from "react";

import type { InstallFilter } from "./installs";
import { saveChoice, savedChoice } from "./saved-choice";

const FILTER_KEY = "installs-filter";
const FILTERS: readonly InstallFilter[] = [
	"all",
	"conflicts",
	"disabled",
	"enabled",
];

export interface OpenRow {
	/** Folders open in the row's file tree; not set until one is touched. */
	folders?: ReadonlySet<string>;
	/** The text in the row's file search. */
	search: string;
}

export interface InstallsView {
	filter: InstallFilter;
	query: string;
	/** The open rows, by `rowId`. */
	rows: ReadonlyMap<string, OpenRow>;
}

let view: InstallsView = {
	filter: savedChoice(FILTER_KEY, FILTERS) ?? "all",
	query: "",
	rows: new Map(),
};
const watchers = new Set<() => void>();

export const installsView = () => view;

export function setInstallsView(patch: Partial<InstallsView>) {
	view = { ...view, ...patch };
	if (patch.filter) {
		saveChoice(FILTER_KEY, patch.filter);
	}
	for (const notify of watchers) {
		notify();
	}
}

/** The same name can be in both folders, so on or off is part of the id. */
export const rowId = (entry: { enabled: boolean; name: string }) =>
	`${entry.enabled ? "on" : "off"}:${entry.name}`;

/**
 * Each row's key in the list: its name, so a row that is turned on or off stays
 * the same one and the keyboard stays on its switch. A name in both folders
 * takes its `rowId`.
 */
export function rowKeys(entries: readonly { name: string }[]) {
	const names = new Set<string>();
	const twice = new Set<string>();
	for (const { name } of entries) {
		(names.has(name) ? twice : names).add(name);
	}
	return (entry: { enabled: boolean; name: string }) =>
		twice.has(entry.name) ? rowId(entry) : entry.name;
}

function changeRows(change: (rows: Map<string, OpenRow>) => void) {
	const rows = new Map(view.rows);
	change(rows);
	setInstallsView({ rows });
}

export const toggleRow = (id: string) =>
	changeRows((rows) => {
		if (!rows.delete(id)) {
			rows.set(id, { search: "" });
		}
	});

export const updateRow = (id: string, patch: Partial<OpenRow>) =>
	changeRows((rows) => {
		rows.set(id, { search: "", ...rows.get(id), ...patch });
	});

/** An entry that is turned on or off goes to the other folder: stay as open. */
export const carryRow = (from: string, to: string) =>
	changeRows((rows) => {
		const row = rows.get(from);
		if (row) {
			rows.set(to, row);
		} else {
			rows.delete(to);
		}
	});

const subscribe = (notify: () => void) => {
	watchers.add(notify);
	return () => {
		watchers.delete(notify);
	};
};

export const useInstallsView = () =>
	useSyncExternalStore(subscribe, installsView);

/** One row, so a letter in the search doesn't draw every row again (#2484). */
export const useOpenRow = (id: string) =>
	useSyncExternalStore(subscribe, () => view.rows.get(id));
