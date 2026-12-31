// Installing a GameBanana mod from any page. The download goes on when the
// player leaves the page, so what it asks then waits here for the window at
// the root of the app (components/mod-window.tsx).
import { queryOptions, useQuery } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { toast } from "sonner";

import {
	installedText,
	type ModChoice,
	type ModQuestion,
	type ModUpdate,
} from "./gamebanana";
import type { CustomEntry } from "./installs";
import { keys, useCommand, useCustom } from "./queries";
import { call } from "./tauri";

export interface NamedMod {
	id: number;
	name: string;
}

export type ModAsk =
	/** TF2 is running: install once it is closed. */
	| { fileId: number; kind: "closed"; mod: NamedMod }
	| { kind: "pick"; mod: NamedMod; question: ModQuestion };

let asks: readonly ModAsk[] = [];
const watchers = new Set<() => void>();

function setAsks(next: readonly ModAsk[]) {
	asks = next;
	for (const notify of watchers) {
		notify();
	}
}

const subscribe = (notify: () => void) => {
	watchers.add(notify);
	return () => {
		watchers.delete(notify);
	};
};

/** The first question that waits for an answer. */
export const useModAsk = () =>
	useSyncExternalStore(subscribe, () => asks[0] ?? null);

export const answered = (ask: ModAsk) =>
	setAsks(asks.filter((other) => other !== ask));

/** Which of the mods in the file; a newer question takes an old one's place. */
export const askParts = (mod: NamedMod, question: ModQuestion) =>
	setAsks([
		...asks.filter(
			(other) => !(other.kind === "pick" && other.mod.id === mod.id)
		),
		{ kind: "pick", mod, question },
	]);

export function useModInstall() {
	const run = useCommand("gamebanana_install", [keys.custom, keys.content]);
	const install = async (mod: NamedMod, fileId: number, choice?: ModChoice) => {
		// useCommand has already said what went wrong.
		const done = await run
			.mutateAsync({ choice, fileId, id: mod.id })
			.catch(() => null);
		if (done?.kind === "choose") {
			askParts(mod, done);
		} else if (done) {
			toast.success(installedText(mod.name, done));
		}
	};
	return {
		install,
		/** Waits in a window while Steam says TF2 is running. */
		start: async (mod: NamedMod, fileId: number) => {
			const running = await call("tf2_running").catch(() => null);
			if (running) {
				setAsks([...asks, { fileId, kind: "closed", mod }]);
			} else {
				await install(mod, fileId);
			}
		},
	};
}

const MINUTE = 60_000;

export const modQuery = (id: number) =>
	queryOptions({
		queryFn: () => call("gamebanana_mod", { id }),
		queryKey: [...keys.gamebanana, "mod", id],
		retry: false,
		staleTime: 10 * MINUTE,
	});

/** GameBanana's mods in `tf/custom` by their id; one that is on comes first. */
export function useInstalledMods(): ReadonlyMap<number, CustomEntry> {
	const entries = useCustom().data?.entries ?? [];
	const mods = new Map<number, CustomEntry>();
	for (const entry of entries) {
		const id = entry.source?.id;
		if (id && (entry.enabled || !mods.has(id))) {
			mods.set(id, entry);
		}
	}
	return mods;
}

const NO_UPDATES: readonly ModUpdate[] = [];

/** Installed mods with a newer file. `enabled`: there is one to ask about. */
export function useModUpdates(enabled: boolean): readonly ModUpdate[] {
	const { data } = useQuery({
		enabled,
		queryFn: () => call("gamebanana_updates"),
		queryKey: keys.modUpdates,
		retry: false,
		staleTime: 10 * MINUTE,
	});
	return (enabled && data) || NO_UPDATES;
}
