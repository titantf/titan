import type { HostChange } from "@hype/contracts/staff-server-hosts";

import { api, withQuery } from "@/lib/api-client";
import { sendForm } from "@/lib/send-form";

import { hostApi } from "./host-queries";

/** A change to the files of a server's machine, as its page asks for it. */
export type FileChange =
	| { files: File[]; kind: "upload"; replace: boolean }
	| { from: string; kind: "move"; to: string }
	| { kind: "delete"; path: string }
	| { kind: "folder"; path: string };

const DONE: Record<FileChange["kind"], string> = {
	delete: "Deleted",
	folder: "Folder made",
	move: "Renamed",
	upload: "Uploaded",
};

/** Only an upload and a delete can take the machine a while. */
type Answer = { ok: true } & Partial<HostChange>;

/** Uploads go to the folder on screen; the other changes carry their own paths. */
export function sendFileChange(
	id: string,
	dir: string,
	change: FileChange
): Promise<Answer> {
	if (change.kind === "upload") {
		const form = new FormData();
		for (const file of change.files) {
			form.append("files", file);
		}
		return sendForm<Answer>(
			"POST",
			withQuery(hostApi(id, "/files/upload"), {
				path: dir,
				replace: change.replace ? 1 : undefined,
			}),
			form
		);
	}
	if (change.kind === "delete") {
		return api.post<Answer>(hostApi(id, "/files/delete"), {
			paths: [change.path],
		});
	}
	if (change.kind === "folder") {
		return api.post<Answer>(hostApi(id, "/files/folder"), {
			path: change.path,
		});
	}
	return api.post<Answer>(hostApi(id, "/files/move"), {
		from: change.from,
		to: change.to,
	});
}

export const fileChangeText = (change: FileChange, answer: Answer): string =>
	answer.pending
		? "The machine is still working on it. Open the folder again in a moment."
		: DONE[change.kind];

/** The names among `files` that the folder already has, as it spells them. */
export function takenNames(
	files: readonly { name: string }[],
	entries: readonly { name: string }[]
): string[] {
	const wanted = new Set(files.map((file) => file.name.toLowerCase()));
	return entries
		.map((entry) => entry.name)
		.filter((name) => wanted.has(name.toLowerCase()));
}

export const joinPath = (dir: string, name: string): string =>
	dir ? `${dir}/${name.trim()}` : name.trim();
