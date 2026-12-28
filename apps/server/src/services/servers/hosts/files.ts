// The files of a game server's machine, through its panel (../hosts.ts).
// Paths are relative to the server's data root (`""`). Files that hold keys or
// passwords are never listed, opened, changed or sent: by their name
// (`isHiddenHostPath`), by what is in them (`hasSecretText`), as the target of
// a link, or inside a folder that is moved or deleted (./folder-check).
import { createHash } from "node:crypto";
import {
	baseName,
	cleanHostPath,
	HOST_EDIT_MAX_BYTES,
	HOST_UPLOAD_MAX_BYTES,
	type HostChange,
	type HostFileContent,
	type HostFileEntry,
	type HostFileList,
	type HostFileType,
	type HostUploaded,
	hasSecretText,
	isHiddenHostPath,
	parentPath,
} from "@hype/contracts/staff-server-hosts";

import { badRequest, HttpError } from "../../../lib/errors";
import { type LogHost, managed } from "../hosts";
import { runChange, runLogged } from "./change";
import { hostCall } from "./client";
import { assertNoSecretsInside } from "./folder-check";
import type { HostTarget } from "./targets";

export const FILE_TOO_BIG = {
	code: "FILE_TOO_BIG",
	description: "The file is too big for this",
	status: 413,
};
export const FILE_CHANGED = {
	code: "FILE_CHANGED",
	description: "Somebody else changed the file since it was opened",
	status: 409,
};
export const FILE_EXISTS = {
	code: "FILE_EXISTS",
	description:
		"A file with this name is already there (an upload may send `replace`)",
	status: 409,
};

const DELETE_TIMEOUT_MS = 5 * 60_000;
/** A zero byte in this first part of a file: data, not text. */
const TEXT_PROBE_BYTES = 8192;

/** A clean path that is not hidden; `top` allows the data root itself. */
export function hostPath(raw: string, top = false): string {
	const path = cleanHostPath(raw);
	if (path === null) {
		throw badRequest("Not a path inside the server's folder");
	}
	if (path === "" && !top) {
		throw badRequest("Pick a file or folder, not the server's folder itself");
	}
	if (isHiddenHostPath(path)) {
		throw new HttpError(
			403,
			"HIDDEN_PATH",
			"This file holds keys or passwords and cannot be used here"
		);
	}
	return path;
}

interface PanelEntry {
	editable?: boolean;
	modifiedAt?: number | null;
	name?: string;
	path?: string;
	size?: number;
	type?: string;
}

const TYPES = new Set<HostFileType>(["directory", "file", "symlink"]);
/** Below this a time is in seconds, not milliseconds. */
const SECONDS_BELOW = 100_000_000_000;

function modified(value: number | null | undefined): string | null {
	if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
		return null;
	}
	return new Date(value < SECONDS_BELOW ? value * 1000 : value).toISOString();
}

function toEntry(dir: string, raw: PanelEntry): HostFileEntry | null {
	const name = baseName(raw.name ?? raw.path ?? "");
	const path = cleanHostPath(dir ? `${dir}/${name}` : name);
	if (!(name && path) || isHiddenHostPath(path)) {
		return null;
	}
	return {
		editable: raw.editable === true,
		modifiedAt: modified(raw.modifiedAt),
		name,
		path,
		size: raw.size ?? 0,
		type: TYPES.has(raw.type as HostFileType)
			? (raw.type as HostFileType)
			: "file",
	};
}

const byFolderThenName = (a: HostFileEntry, b: HostFileEntry) =>
	Number(b.type === "directory") - Number(a.type === "directory") ||
	a.name.localeCompare(b.name);

async function listOn(target: HostTarget, path: string): Promise<HostFileList> {
	const answer = await hostCall<{ entries?: PanelEntry[] }>(
		target,
		"GET",
		"/files",
		{ query: { path } }
	);
	const all = answer.entries ?? [];
	const entries = all
		.map((entry) => toEntry(path, entry))
		.filter((entry): entry is HostFileEntry => entry !== null)
		.sort(byFolderThenName);
	return { entries, hidden: all.length - entries.length, path };
}

/** The files in a folder. */
export async function listFiles(
	id: string,
	raw: string
): Promise<HostFileList> {
	const path = hostPath(raw, true);
	const { target } = await managed(id);
	return listOn(target, path);
}

const missing = () =>
	new HttpError(404, "HOST_NOT_FOUND", "No such file on the server");

/** The file's or folder's entry; 404 when it is not there. */
async function entryOf(
	target: HostTarget,
	path: string
): Promise<HostFileEntry> {
	const list = await listOn(target, parentPath(path));
	const entry = list.entries.find((e) => e.path === path);
	if (!entry) {
		throw missing();
	}
	return entry;
}

/** The entry of a real file. A link may lead to a file that is hidden. */
async function fileEntry(
	target: HostTarget,
	path: string
): Promise<HostFileEntry> {
	const entry = await entryOf(target, path);
	if (entry.type === "directory") {
		throw badRequest("This is a folder, not a file");
	}
	if (entry.type === "symlink") {
		throw new HttpError(
			403,
			"HIDDEN_PATH",
			"This is a link to another file and cannot be used here"
		);
	}
	return entry;
}

const secretInside = () =>
	new HttpError(
		403,
		"HIDDEN_PATH",
		"This file has a password or key in it and cannot be used here"
	);

/** The text of a small file; null when it is not text. */
function textOf(bytes: Uint8Array): string | null {
	return bytes.subarray(0, TEXT_PROBE_BYTES).includes(0)
		? null
		: new TextDecoder().decode(bytes);
}

function assertNoSecrets(bytes: Uint8Array): void {
	const text = textOf(bytes);
	if (text !== null && hasSecretText(text)) {
		throw secretInside();
	}
}

const versionOf = (content: string): string =>
	createHash("sha256").update(content).digest("hex").slice(0, 32);

/** A text file as it is on the machine now, checked for secrets. */
async function readText(
	target: HostTarget,
	path: string
): Promise<HostFileContent> {
	const entry = await fileEntry(target, path);
	if (!entry.editable) {
		throw badRequest("This file is not text. Download it instead.");
	}
	if (entry.size > HOST_EDIT_MAX_BYTES) {
		throw new HttpError(
			413,
			FILE_TOO_BIG.code,
			"This file is too big to open here. Download it instead."
		);
	}
	const answer = await hostCall<{ content?: unknown; size?: number }>(
		target,
		"GET",
		"/files/content",
		{ query: { path } }
	);
	const content = typeof answer.content === "string" ? answer.content : "";
	if (hasSecretText(content)) {
		throw secretInside();
	}
	return {
		content,
		path,
		size: answer.size ?? entry.size,
		version: versionOf(content),
	};
}

export async function readFile(
	id: string,
	raw: string,
	log: LogHost
): Promise<HostFileContent> {
	const path = hostPath(raw);
	const { host, target } = await managed(id);
	const file = await readText(target, path);
	await log(`opened ${path} on ${host.name}`);
	return file;
}

/**
 * Save a text file that is already there. With `version` (from `readFile`)
 * it is refused when the file changed in the meantime.
 */
export async function writeFile(
	id: string,
	input: { content: string; path: string; version?: string },
	log: LogHost
): Promise<string> {
	const path = hostPath(input.path);
	const { content, version } = input;
	if (Buffer.byteLength(content) > HOST_EDIT_MAX_BYTES) {
		throw new HttpError(
			413,
			FILE_TOO_BIG.code,
			"This file is too big to save here"
		);
	}
	if (hasSecretText(content)) {
		throw new HttpError(
			403,
			"HIDDEN_PATH",
			"Do not put passwords or keys in a file here. Set them on the machine."
		);
	}
	const { host, target } = await managed(id, true);
	const now = await readText(target, path);
	if (version !== undefined && version !== now.version) {
		throw new HttpError(
			409,
			FILE_CHANGED.code,
			"This file was changed since you opened it. Copy your text, then open it again."
		);
	}
	await runLogged(log, `edited ${path} on ${host.name}`, () =>
		hostCall(target, "PUT", "/files/content", { json: { content, path } })
	);
	return versionOf(content);
}

export async function makeFolder(
	id: string,
	raw: string,
	log: LogHost
): Promise<void> {
	const path = hostPath(raw);
	const { host, target } = await managed(id, true);
	await runLogged(log, `made folder ${path} on ${host.name}`, () =>
		hostCall(target, "POST", "/files/mkdir", { json: { path } })
	);
}

/** Refuses a folder that holds hidden files: they would go with it. */
async function assertMovable(
	target: HostTarget,
	paths: readonly string[]
): Promise<void> {
	const entries = await Promise.all(paths.map((path) => entryOf(target, path)));
	await assertNoSecretsInside(
		target,
		entries.filter((e) => e.type === "directory").map((e) => e.path)
	);
}

export async function renamePath(
	id: string,
	input: { from: string; to: string },
	log: LogHost
): Promise<void> {
	const from = hostPath(input.from);
	const to = hostPath(input.to);
	const { host, target } = await managed(id, true);
	await assertMovable(target, [from]);
	await assertFree(target, parentPath(to), [to], { self: from });
	await runLogged(log, `moved ${from} to ${to} on ${host.name}`, () =>
		hostCall(target, "POST", "/files/rename", { json: { from, to } })
	);
}

export async function deletePaths(
	id: string,
	raw: string[],
	log: LogHost
): Promise<HostChange> {
	const paths = [...new Set(raw.map((path) => hostPath(path)))];
	const { host, target } = await managed(id, true);
	await assertMovable(target, paths);
	return runChange(log, `deleted ${paths.join(", ")} on ${host.name}`, () =>
		hostCall(target, "POST", "/files/delete", {
			json: { paths },
			timeoutMs: DELETE_TIMEOUT_MS,
		})
	);
}

/**
 * Refuses names that are taken, unless `replace` names plain files. `self` is
 * the file that gets the new name: it does not stand in its own way when only
 * the letter case changes.
 */
async function assertFree(
	target: HostTarget,
	dir: string,
	paths: readonly string[],
	{ replace = false, self }: { replace?: boolean; self?: string }
): Promise<void> {
	const { entries } = await listOn(target, dir);
	// Some machines do not tell `A.txt` from `a.txt`.
	const wanted = new Set(paths.map((path) => path.toLowerCase()));
	const taken = entries.filter(
		(e) => e.path !== self && wanted.has(e.path.toLowerCase())
	);
	const odd = taken.find((e) => e.type !== "file");
	if (odd) {
		throw badRequest(`${odd.name} is a folder or a link on the server`);
	}
	if (taken.length > 0 && !replace) {
		throw new HttpError(
			409,
			FILE_EXISTS.code,
			`Already there: ${taken.map((e) => e.name).join(", ")}`
		);
	}
}

export async function uploadFiles(
	id: string,
	input: { dir: string; files: File[]; replace: boolean },
	log: LogHost
): Promise<HostUploaded> {
	const { files, replace } = input;
	const dir = hostPath(input.dir, true);
	if (files.length === 0) {
		throw badRequest("Pick a file to upload");
	}
	const total = files.reduce((sum, file) => sum + file.size, 0);
	if (total > HOST_UPLOAD_MAX_BYTES) {
		throw new HttpError(
			413,
			FILE_TOO_BIG.code,
			"These files are too big to upload here"
		);
	}
	const form = new FormData();
	const paths: string[] = [];
	for (const file of files) {
		const name = baseName(file.name.replaceAll("\\", "/"));
		if (name === "" || name === ".") {
			throw badRequest("A file has no name");
		}
		const path = hostPath(dir ? `${dir}/${name}` : name);
		paths.push(path);
		form.append("files", file, baseName(path));
	}
	if (new Set(paths.map((path) => path.toLowerCase())).size < paths.length) {
		throw badRequest("Two of these files have the same name");
	}
	const contents = await Promise.all(files.map((file) => file.arrayBuffer()));
	for (const content of contents) {
		assertNoSecrets(new Uint8Array(content));
	}
	const { host, target } = await managed(id, true);
	await assertFree(target, dir, paths, { replace });
	const change = await runChange(
		log,
		`uploaded ${paths.join(", ")} to ${host.name}`,
		() =>
			hostCall(target, "POST", "/files/upload", {
				body: form,
				query: { path: dir },
			})
	);
	return { ...change, uploaded: paths };
}

/**
 * A file download. A small one is read here first and refused when it is text
 * with a password or key in it; a bigger one is streamed on as it comes.
 */
export async function downloadFile(
	id: string,
	raw: string,
	log: LogHost,
	signal?: AbortSignal
): Promise<{
	body: ArrayBuffer | Response["body"];
	name: string;
	size: string | null;
}> {
	const path = hostPath(raw);
	const { host, target } = await managed(id);
	const entry = await fileEntry(target, path);
	const res = await hostCall<Response>(target, "GET", "/files/download", {
		query: { path },
		raw: true,
		signal,
	});
	const name = baseName(path);
	const size = res.headers.get("content-length");
	if (Math.max(entry.size, Number(size)) > HOST_UPLOAD_MAX_BYTES) {
		await log(`downloaded ${path} from ${host.name}`);
		return { body: res.body, name, size };
	}
	const body = await res.arrayBuffer();
	assertNoSecrets(new Uint8Array(body));
	await log(`downloaded ${path} from ${host.name}`);
	return { body, name, size: String(body.byteLength) };
}
