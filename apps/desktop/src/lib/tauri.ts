// Typed bridge to the Rust commands. Inside Tauri it uses `invoke`/`listen`;
// in a plain browser (`vite dev`) it falls back to an in-memory mock so the
// UI can be developed and screenshotted without the native shell.
import type { CommandName, Commands, Events } from "./types";

type Args<K extends CommandName> = Commands[K]["args"];
type Result<K extends CommandName> = Commands[K]["result"];

/** True inside the Tauri webview. */
export function isTauri(): boolean {
	return (
		typeof window !== "undefined" &&
		("__TAURI_INTERNALS__" in window || "isTauri" in window)
	);
}

export async function call<K extends CommandName>(
	command: K,
	...args: Args<K> extends undefined ? [] : [Args<K>]
): Promise<Result<K>> {
	if (isTauri()) {
		const { invoke } = await import("@tauri-apps/api/core");
		return invoke<Result<K>>(command, args[0] as Record<string, unknown>);
	}
	const { mockCall } = await import("./mock");
	return mockCall(command, args[0]) as Promise<Result<K>>;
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
	const { mockListen } = await import("./mock");
	return mockListen(event, handler);
}

/** Native file dialogs (browser mock returns a fixed path). */
export async function pickFolder(title: string): Promise<string | null> {
	if (!isTauri()) {
		return "/home/player/.local/share/Steam/steamapps/common/Team Fortress 2";
	}
	const { open } = await import("@tauri-apps/plugin-dialog");
	const result = await open({ directory: true, multiple: false, title });
	return typeof result === "string" ? result : null;
}

export async function pickZip(save: boolean): Promise<string | null> {
	if (!isTauri()) {
		return "/home/player/titan-custom-backup.zip";
	}
	const dialog = await import("@tauri-apps/plugin-dialog");
	const filters = [{ extensions: ["zip"], name: "Zip archive" }];
	if (save) {
		return dialog.save({ defaultPath: "titan-custom-backup.zip", filters });
	}
	const result = await dialog.open({ filters, multiple: false });
	return typeof result === "string" ? result : null;
}

/** Normalizes rejected command errors (`{ code, message }`) for display. */
export function errorMessage(error: unknown): string {
	if (error && typeof error === "object" && "message" in error) {
		return String((error as { message: unknown }).message);
	}
	return String(error);
}

export function errorCode(error: unknown): string | null {
	if (error && typeof error === "object" && "code" in error) {
		return String((error as { code: unknown }).code);
	}
	return null;
}
