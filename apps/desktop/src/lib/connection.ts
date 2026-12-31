// Whether titan.tf can be reached (src-tauri/src/offline.rs, #1380). Rust
// watches it and keeps trying; this side shows it, asks for a check when the
// PC's own network comes or goes, and reads everything again once it is back.
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";

import { liveConnection } from "./live";
import { call, onEvent } from "./tauri";
import { formatDateTime } from "./time";

/** `offline`: no answer at all. `down`: titan.tf answers but doesn't work. */
export type Reach = "down" | "offline" | "online";

export interface ConnectionView {
	state: Reach;
	/** When the saved copy on screen was last fresh (ms); null while online. */
	updatedAt: number | null;
}

export interface ConnectionCommands {
	/** `check` asks titan.tf now, else what is known. */
	connection_status: { args: { check: boolean }; result: ConnectionView };
}

export interface ConnectionEvents {
	"connection://changed": ConnectionView;
}

let current: ConnectionView = { state: "online", updatedAt: null };
const viewers = new Set<() => void>();
const returns = new Set<() => void>();

function show(next: ConnectionView) {
	if (next.state === current.state && next.updatedAt === current.updatedAt) {
		return;
	}
	const back = current.state !== "online" && next.state === "online";
	current = next;
	for (const notify of viewers) {
		notify();
	}
	if (back) {
		for (const notify of returns) {
			notify();
		}
	}
}

const subscribe = (notify: () => void) => {
	viewers.add(notify);
	return () => {
		viewers.delete(notify);
	};
};
const snapshot = () => current;

export const useConnection = (): ConnectionView =>
	useSyncExternalStore(subscribe, snapshot);

/** Whether titan.tf answers right now, for a message that is said once. */
export const isOnline = () => current.state === "online";

const subscribeNetwork = (notify: () => void) => {
	window.addEventListener("online", notify);
	window.addEventListener("offline", notify);
	return () => {
		window.removeEventListener("online", notify);
		window.removeEventListener("offline", notify);
	};
};

/** Whether this PC has a network at all. */
export const useNetwork = (): boolean =>
	useSyncExternalStore(subscribeNetwork, () => navigator.onLine);

/** Runs `handler` each time titan.tf is back after being out of reach. */
export function useBackOnline(handler: () => void) {
	useEffect(() => {
		returns.add(handler);
		return () => {
			returns.delete(handler);
		};
	}, [handler]);
}

/** Asks titan.tf right now; true when it answers. */
export async function checkConnection(): Promise<boolean> {
	try {
		show(await call("connection_status", { check: true }));
	} catch {
		// The answer that counts is the state: it stays as it was.
	}
	return current.state === "online";
}

/** What the banner says; null while online. */
export function connectionText(
	{ state, updatedAt }: ConnectionView,
	network: boolean,
	zone: string
): string | null {
	if (state === "online") {
		return null;
	}
	let what = "Can't reach titan.tf right now.";
	if (!network) {
		what = "You're offline.";
	} else if (state === "down") {
		what = "titan.tf is down right now.";
	}
	return updatedAt === null
		? what
		: `${what} Last updated ${formatDateTime(updatedAt, zone)}.`;
}

/** Mount once at the app root: follows Rust and the PC's own network. */
export function useConnectionWatch() {
	const client = useQueryClient();
	useEffect(() => {
		let live = true;
		let heard = false;
		let unlisten: (() => void) | undefined;
		onEvent("connection://changed", (next) => {
			heard = true;
			show(next);
		}).then((fn) => {
			if (live) {
				unlisten = fn;
			} else {
				fn();
			}
		});
		call("connection_status", { check: false })
			.then((now) => {
				// An event since is newer than this answer.
				if (live && !heard) {
					show(now);
				}
			})
			.catch(() => undefined);
		const check = () => {
			checkConnection();
		};
		window.addEventListener("online", check);
		window.addEventListener("offline", check);
		return () => {
			live = false;
			unlisten?.();
			window.removeEventListener("online", check);
			window.removeEventListener("offline", check);
		};
	}, []);

	const back = useCallback(() => {
		toast.success("Back online");
		liveConnection.restart();
		client.invalidateQueries().catch(() => undefined);
	}, [client]);
	useBackOnline(back);
}

/** What a Retry button needs of a query. */
export interface Retryable {
	isFetching: boolean;
	refetch: () => Promise<unknown>;
}

/**
 * Retry for something that didn't load: while titan.tf is out of reach it is
 * asked first, so one press is enough once the connection is back.
 */
export function useRetry({ isFetching, refetch }: Retryable) {
	const [checking, setChecking] = useState(false);
	const retry = async () => {
		if (current.state !== "online") {
			setChecking(true);
			await checkConnection();
			setChecking(false);
		}
		await refetch();
	};
	return {
		busy: checking || isFetching,
		retry: () => {
			retry().catch(() => undefined);
		},
	};
}
