// Typed bridge to the Rust commands. Inside Tauri it uses `invoke`/`listen`;
// in a plain browser under `vite dev` (UI work, the e2e suite) it falls back
// to an in-memory mock. A production build (`vite build`, the installer) has
// no mock at all: `import.meta.env.DEV` is false there, so the mock chunk is
// never emitted and a missing Tauri bridge is an error, not fake data.
import { openTwoStep } from "@hype/site/lib/two-step-confirm";

import { isBannedError, noteBanned } from "./ban";
import type { CommandName, Commands, Events } from "./types";

/** The browser mock backend; only a dev server has it. */
function mockBackend() {
	return import.meta.env.DEV
		? import("./mock")
		: Promise.reject(new Error("Titan Launcher runs only in its app window."));
}

type Args<K extends CommandName> = Commands[K]["args"];
type Result<K extends CommandName> = Commands[K]["result"];

/** True inside the Tauri webview. */
export function isTauri(): boolean {
	return (
		typeof window !== "undefined" &&
		("__TAURI_INTERNALS__" in window || "isTauri" in window)
	);
}

async function send<K extends CommandName>(
	command: K,
	...args: Args<K> extends undefined ? [] : [Args<K>]
): Promise<Result<K>> {
	if (isTauri()) {
		const { invoke } = await import("@tauri-apps/api/core");
		return invoke<Result<K>>(command, args[0] as Record<string, unknown>);
	}
	const { mockCall } = await mockBackend();
	return mockCall(command, args[0]) as Promise<Result<K>>;
}

export async function call<K extends CommandName>(
	command: K,
	...args: Args<K> extends undefined ? [] : [Args<K>]
): Promise<Result<K>> {
	try {
		return await send(command, ...args);
	} catch (error) {
		if (isBannedError(error)) {
			noteBanned();
		}
		// Only a two-step refusal opens something (two-step-watch.ts).
		openTwoStep(error).catch(() => undefined);
		throw error;
	}
}

export type Unlisten = () => void;

/** Subscribes to a Rust event; returns an unsubscribe function. */
export async function onEvent<E extends keyof Events>(
	event: E,
	handler: (payload: Events[E]) => void
): Promise<Unlisten> {
	if (isTauri()) {
		const { listen } = await import("@tauri-apps/api/event");
		return listen<Events[E]>(event, (e) => handler(e.payload));
	}
	const { mockListen } = await mockBackend();
	return mockListen(event, handler);
}

/**
 * Native file dialogs (the dev-server mock returns a fixed path). `from` is
 * the folder the dialog opens in.
 */
export async function pickFolder(
	title: string,
	from?: string | null
): Promise<string | null> {
	if (import.meta.env.DEV && !isTauri()) {
		return "/home/player/.local/share/Steam/steamapps/common/Team Fortress 2";
	}
	const { open } = await import("@tauri-apps/plugin-dialog");
	const result = await open({
		defaultPath: from ?? undefined,
		directory: true,
		multiple: false,
		title,
	});
	return typeof result === "string" ? result : null;
}

export async function pickZip(
	save: boolean,
	name = "titan-custom-backup.zip"
): Promise<string | null> {
	if (import.meta.env.DEV && !isTauri()) {
		return `/home/player/${name}`;
	}
	const dialog = await import("@tauri-apps/plugin-dialog");
	const filters = [{ extensions: ["zip"], name: "Zip archive" }];
	if (save) {
		return dialog.save({ defaultPath: name, filters });
	}
	const result = await dialog.open({ filters, multiple: false });
	return typeof result === "string" ? result : null;
}

const textOf = (error: unknown, key: "code" | "detail" | "message") => {
	const value =
		error && typeof error === "object"
			? (error as Record<string, unknown>)[key]
			: undefined;
	return typeof value === "string" && value ? value : null;
};

/**
 * What to tell people about a rejected command. Rust sends a sentence with a
 * code (src-tauri/src/friendly.rs); anything else is a fault in the page, and
 * its text is for the log, never for the screen (#1380).
 */
export function errorMessage(error: unknown): string {
	const message = textOf(error, "message");
	return textOf(error, "code") && message
		? message
		: "Something went wrong. Try again.";
}

/** The technical text behind "Show details"; null when there is none. */
export const errorDetail = (error: unknown): string | null =>
	textOf(error, "detail");

export function errorCode(error: unknown): string | null {
	if (error && typeof error === "object" && "code" in error) {
		return String((error as { code: unknown }).code);
	}
	return null;
}
