// Whether TF2 is running (Steam's own note, src-tauri/src/play.rs), and the
// words and commands of the PLAY button in the sidebar and on Home.
import {
	type QueryClient,
	useIsMutating,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { useEffect } from "react";
import { toast } from "sonner";

import { pollEvery, setPlaying, useActivity } from "./activity";
import { keys } from "./keys";
import { useCommand, useGame } from "./queries";
import { call, errorMessage } from "./tauri";
import type { GameStatus } from "./types";

export interface GameRun {
	/** Whether Stop can close TF2's window on this system. */
	canStop: boolean;
	/** Idle mode's TF2 (#1211), and whether it got the options it needs. */
	idle?: IdlePhase | null;
	running: boolean;
}

/**
 * What Windows says about the TF2 that Idle mode started. `plain`: it has no
 * text mode; `noServer`: it has, but not the server to join; `unknown`: its
 * options can't be read here (idle.rs).
 */
export type IdlePhase =
	| "noServer"
	| "plain"
	| "running"
	| "starting"
	| "unknown";

/** Part of `Commands` in types.ts. */
export interface GameCommands {
	launch_tf2: { args: undefined; result: null };
	/** Idle mode: TF2 in text mode joins this live server (src-tauri/src/idle.rs). */
	start_idle: { args: { serverId: string }; result: null };
	/** Asks TF2 to close, the way its X does. */
	stop_tf2: { args: undefined; result: null };
	tf2_state: { args: undefined; result: GameRun };
}

const POLL_MS = 2000;
/** Out of focus while TF2 runs (#1101): coming back in front asks at once. */
const QUIET_POLL_MS = 15_000;
/** TF2 saves its settings on the way out; past this it isn't closing. */
const CLOSE_MS = 20_000;
const STOP = ["stop-tf2"];

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

const readRun = () => call("tf2_state");

/** PLAY's tooltip: where TF2 stands on this PC. */
export function gameStatusText(
	game: Pick<GameStatus, "install"> | undefined
): string {
	if (!game) {
		return "Detecting TF2…";
	}
	if (!game.install) {
		return "TF2 not found";
	}
	const { patchVersion } = game.install;
	return patchVersion ? `TF2 · patch ${patchVersion}` : "TF2 found";
}

/** Asks TF2 to close (Idle mode's is ended if it ignores that) and stays pending until Steam says it has. */
async function stopAndWait(client: QueryClient) {
	await call("stop_tf2");
	const giveUp = Date.now() + CLOSE_MS;
	while (Date.now() < giveUp) {
		// biome-ignore lint/performance/noAwaitInLoops: one look after another
		const run = await readRun();
		client.setQueryData(keys.gameRun, run);
		if (!run.running) {
			return;
		}
		await wait(500);
	}
	throw Object.assign(new Error("TF2 is still open. Close it in the game."), {
		code: "GAME_RUNNING",
	});
}

/**
 * Mount once at the app root: the one poll of whether TF2 runs (the PLAY
 * buttons only read it), slower while nobody looks (activity.ts).
 */
export function useGameRunWatch() {
	const activity = useActivity();
	const run = useQuery({
		queryFn: readRun,
		queryKey: keys.gameRun,
		refetchInterval: pollEvery(activity, POLL_MS, QUIET_POLL_MS),
		staleTime: 0,
	});
	// Idle mode's TF2 shows nothing: the launcher beside it stays awake.
	const playing = Boolean(run.data?.running && !run.data.idle);
	useEffect(() => setPlaying(playing), [playing]);
}

/** Whether TF2 runs, as the poll above last saw it. */
export const useTf2Open = () =>
	useQuery({
		queryFn: readRun,
		queryKey: keys.gameRun,
		staleTime: Number.POSITIVE_INFINITY,
	}).data?.running ?? false;

/** Everything the PLAY button needs, shared by the sidebar and Home. */
export function usePlay() {
	const client = useQueryClient();
	const game = useGame();
	const launch = useCommand("launch_tf2");
	const run = useQuery({ queryFn: readRun, queryKey: keys.gameRun });
	const stop = useMutation({
		mutationFn: () => stopAndWait(client),
		mutationKey: STOP,
		onError: (error) => toast.error(errorMessage(error)),
	});
	return {
		canStop: run.data?.canStop ?? false,
		idle: run.data?.idle ?? null,
		launch: () => launch.mutate(undefined),
		launching: launch.isPending,
		running: run.data?.running ?? false,
		status: gameStatusText(game.data),
		stop: () => stop.mutate(),
		/** Stop was pressed, here or at the other button, and TF2 is closing. */
		stopping: useIsMutating({ mutationKey: STOP }) > 0,
	};
}
