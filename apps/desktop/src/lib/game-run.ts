// Whether TF2 is running (Steam's own note, src-tauri/src/play.rs), and the
// words and commands of the PLAY button in the sidebar and on Home.
import type { AutoSeedBoost, AutoSeedReason } from "@hype/contracts/auto-seed";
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
import type { CurrentGame } from "./current-game";
import { keys } from "./keys";
import { useCommand, useGame } from "./queries";
import { call, errorMessage } from "./tauri";
import type { GameStatus } from "./types";

/** Where Idle mode's Auto (#1691) has TF2, and why (idle/auto.rs). */
export interface AutoRun {
	/** The extra XP there, or null when that server gives none. */
	boost: AutoSeedBoost | null;
	/** titan.tf's reason, or the launcher's own: no answer, or no move. */
	reason: AutoSeedReason | "notMoved" | "offline" | "signedOut";
	server: { id: string; name: string };
}

/** A Titan pack that is updated before TF2 starts (content/before_play.rs). */
export interface UpdatingPack {
	key: string;
	name: string;
}

export interface GameRun {
	/** Set while Auto picks the server Idle mode runs on. */
	auto?: AutoRun | null;
	/** Whether Stop can close TF2's window on this system. */
	canStop: boolean;
	/** Idle mode's TF2 (#1211), and whether it got the options it needs. */
	idle?: IdlePhase | null;
	/** The player had that TF2 open already, so Stop leaves it open. */
	kept?: boolean;
	running: boolean;
	/** TF2 starts once these packs are updated (#1442). */
	updating?: UpdatingPack[];
}

/**
 * Where Idle mode's TF2 stands (idle.rs). `late`: Steam hasn't opened it yet;
 * `joining`: titan.tf doesn't see it on a server yet; `notJoined`: it had its
 * time to join; `left`: it was on a server; `noServer`: it opened without the
 * server to join; `unknown`: its options can't be read here.
 */
export type IdlePhase =
	| "joining"
	| "late"
	| "left"
	| "noServer"
	| "notJoined"
	| "running"
	| "starting"
	| "unknown";

/** Part of `Commands` in types.ts. */
export interface GameCommands {
	/** Where TF2 is (src-tauri/src/current_game.rs); signed in only. */
	current_game: { args: undefined; result: CurrentGame };
	/** Updates outdated packs first; called again meanwhile, it skips them. */
	launch_tf2: { args: undefined; result: null };
	/** Idle mode: TF2 in the background joins this live server, or with "auto" the one titan.tf names (src-tauri/src/idle.rs). */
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

const NONE: UpdatingPack[] = [];

export const STOP_IDLE_FIRST = "Stop Idle mode first";

/** Steam still holds Idle mode's start: TF2 isn't open yet, Stop ends the wait. */
export const idleWaits = (idle: IdlePhase | null | undefined): boolean =>
	idle === "starting" || idle === "late";

/**
 * Why Play and every Join are off, for their tooltip: Steam still holds Idle
 * mode's start, so TF2 would open on top of it (join.rs refuses it too).
 */
export const idleBlock = (
	idle: IdlePhase | null | undefined
): string | undefined => (idleWaits(idle) ? STOP_IDLE_FIRST : undefined);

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

/** Stop's tooltip: what it does to the TF2 that is open. */
export function stopTip({ idle, kept }: Pick<GameRun, "idle" | "kept">) {
	if (!idle) {
		return "Closes TF2, like its X";
	}
	return kept ? "Stops Idle mode. TF2 stays open." : "Stops Idle mode";
}

/** Whether Stop is done; a TF2 the player had opened stays open. */
export const hasStopped = (kept: boolean, run: GameRun): boolean =>
	!run.idle && (kept || !run.running);

/** Asks TF2 to close (Idle mode's is ended if it ignores that) and stays pending until Steam says it has. */
async function stopAndWait(client: QueryClient) {
	const kept = client.getQueryData<GameRun>(keys.gameRun)?.kept ?? false;
	await call("stop_tf2");
	const giveUp = Date.now() + CLOSE_MS;
	while (Date.now() < giveUp) {
		// biome-ignore lint/performance/noAwaitInLoops: one look after another
		const run = await readRun();
		client.setQueryData(keys.gameRun, run);
		if (hasStopped(kept, run)) {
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

/** `idleBlock` for a Join button, as the poll above last saw it. */
export const useIdleBlock = () =>
	idleBlock(
		useQuery({
			queryFn: readRun,
			queryKey: keys.gameRun,
			staleTime: Number.POSITIVE_INFINITY,
		}).data?.idle
	);

/** Everything the PLAY button needs, shared by the sidebar and Home. */
export function usePlay() {
	const client = useQueryClient();
	const game = useGame();
	const launch = useCommand("launch_tf2", [keys.gameRun]);
	const run = useQuery({ queryFn: readRun, queryKey: keys.gameRun });
	const stop = useMutation({
		mutationFn: () => stopAndWait(client),
		mutationKey: STOP,
		onError: (error) => toast.error(errorMessage(error)),
	});
	return {
		auto: run.data?.auto ?? null,
		canStop: run.data?.canStop ?? false,
		idle: run.data?.idle ?? null,
		kept: run.data?.kept ?? false,
		launch: () => launch.mutate(undefined),
		launching: launch.isPending,
		running: run.data?.running ?? false,
		status: gameStatusText(game.data),
		stop: () => stop.mutate(),
		/** Stop was pressed, here or at the other button, and TF2 is closing. */
		stopping: useIsMutating({ mutationKey: STOP }) > 0,
		/** TF2 starts once these packs are updated; Play skips them. */
		updating: run.data?.updating ?? NONE,
	};
}
