// What a mod, a hit or kill sound, or a backup has to tell when the page that
// started it was let go meanwhile (src-tauri/src/content/queue/late.rs):
// components/late-results.tsx says it once it is loaded.
import { useSyncExternalStore } from "react";

import type { RestoreReport } from "./backup-run";
import type { GamebananaCommands } from "./gamebanana";
import type { SoundCommands, SoundKind } from "./sounds";
import { errorMessage } from "./tauri";
import type { BackupInfo } from "./types";

/** A command's answer, or its error. */
export interface Ended<T> {
	code: string | null;
	done: T | null;
	message: string | null;
}

export type Late =
	| ({ what: "backup" } & Ended<BackupInfo>)
	| ({ what: "restore" } & Ended<RestoreReport>)
	| {
			ended: Ended<GamebananaCommands["gamebanana_install"]["result"]>;
			id: number;
			/** Null when GameBanana did not answer. */
			name: string | null;
			what: "mod";
	  }
	| {
			ended: Ended<SoundCommands["gamebanana_sound_use"]["result"]>;
			id: number;
			name: string | null;
			sound: SoundKind;
			what: "sound";
	  };

const endOf = (late: Late): Ended<unknown> =>
	"ended" in late ? late.ended : late;

function failedText(late: Late): string {
	switch (late.what) {
		case "backup":
			return "The backup didn't finish.";
		case "restore":
			return "The restore didn't finish.";
		default:
			return `Couldn't install ${late.name ?? "a download from GameBanana"}.`;
	}
}

/** Null when it worked, or was stopped on purpose. */
export function lateProblem(late: Late): string | null {
	const { code, done, message } = endOf(late);
	return done || code === "CANCELLED"
		? null
		: `${failedText(late)} ${errorMessage({ code, message })}`;
}

let waiting: readonly Late[] = [];
const watchers = new Set<() => void>();

function setWaiting(next: readonly Late[]) {
	waiting = next;
	for (const notify of watchers) {
		notify();
	}
}

export function cameLate(...late: readonly Late[]) {
	if (late.length > 0) {
		setWaiting([...waiting, ...late]);
	}
}

/** Each is told once. */
export function takeLate(): readonly Late[] {
	const taken = waiting;
	if (taken.length > 0) {
		setWaiting([]);
	}
	return taken;
}

const subscribe = (notify: () => void) => {
	watchers.add(notify);
	return () => {
		watchers.delete(notify);
	};
};

export const useLate = () => useSyncExternalStore(subscribe, () => waiting);
