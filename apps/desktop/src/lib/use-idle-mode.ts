// Idle mode's one state for its two places, PLAY's menu (#1505) and the row
// in Settings → Game (#1211): the server picked, whether Start can be pressed
// and why not. The rules themselves are in idle-mode.ts.
import { useQuery } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";

import { idleWaits, type usePlay } from "./game-run";
import {
	autoLines,
	idleBlocker,
	idleDoubt,
	idlePick,
	idleServerName,
	idleServers,
	TAKE_OVER,
} from "./idle-mode";
import {
	keys,
	useAccount,
	useCommand,
	useServers,
	useSettings,
} from "./queries";
import { saveChoice, savedText } from "./saved-choice";
import { call } from "./tauri";

/** Kept until Idle mode starts there: then it is in the settings. */
const PICK_KEY = "idle-pick";
/** The server (or Auto) picked last, in the menu or in Settings. */
let chosen = savedText(PICK_KEY);
const listeners = new Set<() => void>();

const readChosen = () => chosen;

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

function choose(pick: string) {
	chosen = pick;
	saveChoice(PICK_KEY, pick);
	for (const listener of listeners) {
		listener();
	}
}

/** The name of the server Idle mode runs on; asks for the list only then. */
export function useIdleServerName({
	auto,
	idle,
}: Pick<ReturnType<typeof usePlay>, "auto" | "idle">): string | null {
	const saved = useSettings().data?.idleServer;
	const servers = useQuery({
		enabled: idle !== null && auto === null,
		queryFn: () => call("list_servers"),
		queryKey: keys.servers,
	});
	return idle ? idleServerName(servers.data, saved, auto) : null;
}

/** What to know while it runs without a problem. */
function runningNote({
	canStop,
	kept,
}: Pick<ReturnType<typeof usePlay>, "canStop" | "kept">): string | null {
	if (!canStop) {
		return "To stop it, press Stop on TF2 in your Steam library.";
	}
	return kept ? "Stop leaves TF2 open." : null;
}

/** The line for a TF2 without a problem: on, or on its way to, `server`. */
function whereLine(joining: boolean, server: string | null): string {
	if (joining) {
		return server ? `Joining ${server}` : "Joining a server";
	}
	return server ? `Running on ${server}` : "Running";
}

export function useIdleMode(play: ReturnType<typeof usePlay>) {
	const servers = useServers();
	const account = useAccount().data;
	const signedIn = Boolean(account);
	/** Not known yet (undefined) counts as yes: no member is shut out (#4289). */
	const plus = account ? account.plus : account === undefined;
	const saved = useSettings().data?.idleServer;
	const start = useCommand("start_idle", [keys.settings]);
	const picked = useSyncExternalStore(subscribe, readChosen);
	const joinable = idleServers(servers.data);
	/** TF2 is open and the launcher can hand it to Idle mode (Windows). */
	const open = play.running && play.canStop;
	const pick = idlePick(joinable, picked, saved, signedIn, open, plus);
	const busy = play.idle === "starting" || start.isPending;
	const doubt = idleDoubt(
		play.idle,
		play.canStop,
		servers.data?.find((server) => server.serverId === saved),
		plus
	);
	const joining = play.idle === "joining";
	const on = joining || doubt !== null || play.idle === "running";
	const runningOn = idleServerName(servers.data, saved, play.auto);
	return {
		/** What Auto says about the server it is on. */
		autoLines: play.auto && !doubt ? autoLines(play.auto) : [],
		/** Start was pressed and TF2 isn't open yet. */
		busy,
		canStart: !busy && (open || !play.running) && pick !== null,
		/** Stop closes TF2, or ends the wait for one Steam doesn't open. */
		canStop: idleWaits(play.idle) || (on && play.canStop),
		choose,
		joinable,
		loading: servers.isPending,
		/** Why Start or Stop can't be pressed now. */
		note: play.idle
			? (doubt?.note ?? runningNote(play))
			: (idleBlocker(
					play.running && !open,
					servers.isPending,
					joinable.length
				) ?? (open ? TAKE_OVER : null)),
		/** Idle mode has a TF2, or waits too long for one: Stop goes here. */
		on,
		open,
		pick,
		/** The seats kept for Titan+ and staff are open to the player. */
		plus,
		/** Start goes beside Stop, as "Try again". */
		retry: doubt?.retry ?? false,
		/** Auto needs an account. */
		signedIn,
		start: (onStarted?: () => void) => {
			if (pick) {
				start.mutate(
					{ serverId: pick },
					{
						onSuccess: () => {
							saveChoice(PICK_KEY, null);
							onStarted?.();
						},
					}
				);
			}
		},
		tone: doubt || joining ? ("warn" as const) : ("ok" as const),
		/** Where it runs, or what is wrong instead. */
		where: doubt?.label ?? whereLine(joining, runningOn),
	};
}
