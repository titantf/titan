// What the plugin upload pages say (unit-tested): the pill of an upload, one
// server's result in words, and what a change of servers does.
import {
	PLUGIN_UPLOAD_STATE_LABELS,
	type PluginUploadDetail,
	type PluginUploadOptions,
	type PluginUploadServer,
	type PluginUploadServerState,
	type PluginUploadSummary,
	type PluginUploadTargets,
	serversOfTargets,
} from "@hype/contracts/staff-plugin-uploads";

import type { Tone } from "@/components/admin/kit/status-pill";
import { countLabel } from "@/lib/format";

import type { PickedFile } from "./picked-files";

type Counted = Pick<PluginUploadSummary, "counts" | "removed">;

const STATE_TONES: Record<PluginUploadServerState, Tone> = {
	failed: "bad",
	loaded: "good",
	off: "neutral",
	removing: "wait",
	waiting: "wait",
};

export const serverPill = (
	state: PluginUploadServerState
): { label: string; tone: Tone } => ({
	label: PLUGIN_UPLOAD_STATE_LABELS[state],
	tone: STATE_TONES[state],
});

/** A server has yet to apply something. */
export const isMoving = ({ counts }: Counted): boolean =>
	counts.waiting + counts.removing > 0;

/** The pill of an upload over all its servers: trouble first. */
export function uploadPill({ counts, removed }: Counted): {
	label: string;
	tone: Tone;
} {
	if (removed) {
		return counts.removing > 0
			? { label: "Being removed", tone: "wait" }
			: { label: "Removed", tone: "neutral" };
	}
	if (counts.failed > 0) {
		return { label: `Failed on ${counts.failed}`, tone: "bad" };
	}
	if (counts.waiting + counts.removing > 0) {
		return {
			label: `Waiting on ${counts.waiting + counts.removing}`,
			tone: "wait",
		};
	}
	if (counts.loaded > 0) {
		return { label: `Loaded on ${counts.loaded}`, tone: "good" };
	}
	return counts.off > 0
		? { label: "Switched off", tone: "neutral" }
		: { label: "On no server", tone: "neutral" };
}

/** After a save: when it runs, or that no server has it. */
export const savedText = ({
	counts,
	name,
}: Pick<PluginUploadSummary, "counts" | "name">): string =>
	counts.waiting + counts.loaded + counts.failed > 0
		? `Saved ${name}. It loads at the next map change`
		: `Saved ${name}. No server runs it yet`;

/** "Version 1.4 (upload 3)": the plugin's own version text, and our count. */
export const versionText = ({
	number,
	version,
}: {
	number: number;
	version: string;
}): string =>
	version ? `version ${version} (upload ${number})` : `upload ${number}`;

/** Which version a server runs, and which one it goes to. */
export function runsText(
	server: Pick<PluginUploadServer, "modeOnly" | "runs" | "state" | "wants">,
	nameOf: (number: number) => string
): string {
	const { modeOnly, runs, state, wants } = server;
	// Switched off, it is on the server without being loaded.
	const verb = state === "off" ? "Has" : "Runs";
	const now = runs === null ? "Not running" : `${verb} ${nameOf(runs)}`;
	const next =
		wants === null || wants === runs || state === "off"
			? ""
			: `, goes to ${nameOf(wants)}`;
	return `${now}${next}${modeOnly ? ". Only on maps of its game modes" : ""}`;
}

export const sameTargets = (
	a: PluginUploadTargets,
	b: PluginUploadTargets
): boolean =>
	(["packIds", "serverIds", "templateIds"] as const).every(
		(key) =>
			a[key].length === b[key].length &&
			a[key].every((id) => b[key].includes(id))
	);

export const withTarget = (
	targets: PluginUploadTargets,
	key: keyof PluginUploadTargets,
	id: string,
	on: boolean
): PluginUploadTargets => {
	const rest = targets[key].filter((other) => other !== id);
	return { ...targets, [key]: on ? [...rest, id] : rest };
};

/** Names of a few servers, then how many more. */
function someNames(names: readonly string[]): string {
	const shown = names.slice(0, 3).join(", ");
	const more = names.length - 3;
	return more > 0 ? `${shown} and ${more} more` : shown;
}

/** What saving another choice of servers does, in words. */
export function targetsChange(
	before: PluginUploadTargets,
	after: PluginUploadTargets,
	options: PluginUploadOptions
): string {
	const was = new Set(serversOfTargets(before, options));
	const will = new Set(serversOfTargets(after, options));
	const names = (ids: Set<string>, other: Set<string>) =>
		options.servers
			.filter(({ id }) => ids.has(id) && !other.has(id))
			.map(({ name }) => name);
	const added = names(will, was);
	const gone = names(was, will);
	const parts: string[] = [];
	if (added.length > 0) {
		parts.push(
			`Goes to ${countLabel(added.length, "server")}: ${someNames(added)}.`
		);
	}
	if (gone.length > 0) {
		parts.push(
			`Comes off ${countLabel(gone.length, "server")}: ${someNames(gone)}.`
		);
	}
	return parts.length > 0
		? `${parts.join(" ")} It applies at each server's next map change.`
		: "The same servers run it, chosen another way.";
}

export type UploadChange =
	| { kind: "remove"; revision: number }
	| { kind: "restore"; revision: number }
	| { kind: "retry"; serverId: string }
	| { kind: "return"; revision: number; version: number }
	| { kind: "targets"; revision: number; targets: PluginUploadTargets };

/** The change that takes a change back; null when there is none. */
export function undoOf(
	change: UploadChange,
	before: Pick<PluginUploadDetail, "number" | "targets"> | undefined,
	after: Pick<PluginUploadDetail, "revision" | "versions">
): UploadChange | null {
	const { revision } = after;
	if (change.kind === "remove") {
		return { kind: "restore", revision };
	}
	if (change.kind === "restore") {
		return { kind: "remove", revision };
	}
	if (!before || change.kind === "retry") {
		return null;
	}
	if (change.kind === "targets") {
		return { kind: "targets", revision, targets: before.targets };
	}
	return after.versions.some(({ number }) => number === before.number)
		? { kind: "return", revision, version: before.number }
		: null;
}

/** The form of the check and of the save. */
export function uploadForm(
	files: readonly PickedFile[],
	{
		keep,
		seen,
		targets,
	}: {
		keep: boolean;
		seen?: { id: string; revision: number } | null;
		targets?: PluginUploadTargets;
	}
): FormData {
	const form = new FormData();
	for (const { file } of files) {
		form.append("files", file);
	}
	form.set("paths", JSON.stringify(files.map(({ path }) => path)));
	if (!keep) {
		form.set("keep", "0");
	}
	if (seen) {
		form.set("seen", JSON.stringify(seen));
	}
	if (targets) {
		form.set("targets", JSON.stringify(targets));
	}
	return form;
}
