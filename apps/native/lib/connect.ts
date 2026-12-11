// "Connect" to a game server: open Steam's steam://connect handler, or — on
// phones without one (most) — fall back to offering the address to copy,
// instead of failing silently (native-server-connect-silent-fail).
// Platform-free (bun-tested); `components/connect.ts` wires the device APIs.

export interface ConnectDeps {
	canOpen: (url: string) => Promise<boolean>;
	open: (url: string) => Promise<unknown>;
}

export type ConnectOutcome = "opened" | "fallback";

/** Open `url` when something handles it; "fallback" when nothing does or it fails. */
export async function tryConnect(
	url: string,
	deps: ConnectDeps
): Promise<ConnectOutcome> {
	try {
		if (!(await deps.canOpen(url))) {
			return "fallback";
		}
		await deps.open(url);
		return "opened";
	} catch {
		return "fallback";
	}
}

const CONNECT_RE = /^steam:\/\/connect\/(?<address>[^/?#]+)/iu;

/** `ip:port` from a `steam://connect/<address>[/password]` URL (or the input). */
export function connectAddress(url: string): string {
	const match = CONNECT_RE.exec(url.trim());
	return match?.[1] ? decodeURIComponent(match[1]) : url;
}

export const CONNECT_FALLBACK_TITLE = "Steam is not installed here";
export const connectFallbackMessage = (address: string) =>
	`Connect from TF2 on your computer: open the console and enter\n\nconnect ${address}`;
