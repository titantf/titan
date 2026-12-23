// A limit on how long the page waits for a command, so a click on Join or
// PLAY always ends in something the player sees (#1457).
import type { CommandName } from "./types";

/** Rust answers these as soon as Steam has the link (src-tauri/src/join.rs). */
const STEAM_COMMANDS = new Set<CommandName>(["connect_server", "launch_tf2"]);
const STEAM_MS = 30_000;
const STEAM_SLOW = "Steam didn't answer in time. Open Steam, then try again.";

/** `work`, or an error that says `message` once `ms` have passed. */
export function within<T>(
	work: Promise<T>,
	ms: number,
	message: string
): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const limit = new Promise<never>((_resolve, reject) => {
		timer = setTimeout(
			() => reject(Object.assign(new Error(message), { code: "TIMEOUT" })),
			ms
		);
	});
	return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

/** The command's answer, in time when it is one that hands a link to Steam. */
export const inTime = <T>(command: CommandName, work: Promise<T>) =>
	STEAM_COMMANDS.has(command) ? within(work, STEAM_MS, STEAM_SLOW) : work;
