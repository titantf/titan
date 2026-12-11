/**
 * The browser's side of `/api/climb`: the saved look, a run's start and
 * finish, and the leaderboard. Shapes are the contracts' (one place for
 * the server and the page); every call can fail, and the game plays on
 * without any of them.
 */

import type {
	ClimbFinishResult,
	ClimbLeaderboard,
	ClimbLook,
	ClimbLookResult,
	ClimbRunView,
	ClimbStartInput,
} from "@hype/contracts/climb";
import type { ClimbStep } from "@hype/contracts/climb-replay";

import { api } from "@/lib/api-client";

const BASE = "/api/climb";

/** Query key of the leaderboard (the board and the bests read it). */
export const CLIMB_BOARD_KEY = ["climb", "leaderboard"] as const;

export async function fetchLook(): Promise<ClimbLook | null> {
	return (await api.get<ClimbLookResult>(`${BASE}/look`)).look;
}

export async function saveLook(look: ClimbLook): Promise<void> {
	await api.put<ClimbLookResult>(`${BASE}/look`, look);
}

export function startRun(input: ClimbStartInput): Promise<ClimbRunView> {
	return api.post<ClimbRunView>(`${BASE}/runs`, input);
}

export function finishRun(
	id: string,
	body: { cls: ClimbLook["cls"]; steps: ClimbStep[] }
): Promise<ClimbFinishResult> {
	return api.post<ClimbFinishResult>(
		`${BASE}/runs/${encodeURIComponent(id)}/finish`,
		body
	);
}

export function fetchBoard(): Promise<ClimbLeaderboard> {
	return api.get<ClimbLeaderboard>(`${BASE}/leaderboard`);
}
