// Fort Fortune's calls to the server, one function per route. In a
// development build, `?fixture=1` swaps them for the local fixture
// (./fortune-fixture), which answers the same shapes from the same rules
// without a server. The fixture is loaded only inside the development branch
// below, so a production build has no fixture code and ignores the query.
import type {
	FortuneAttackResult,
	FortuneAttackTargetResult,
	FortuneBuildResult,
	FortuneCheckInResult,
	FortuneHitsReadResult,
	FortuneLeaderboard,
	FortunePlayerView,
	FortuneRaidPickResult,
	FortuneSpinResult,
	FortuneState,
} from "@hype/contracts/fortune";
import { api } from "@/lib/api-client";

/**
 * How an action is sent: the Idempotency-Key of the attempt, the same on
 * every retry (see ./fortune-replay). The fixture ignores it.
 */
export interface FortuneSend {
	idempotencyKey?: string;
}

export interface FortuneApi {
	attack: (
		landmarkId: string,
		send?: FortuneSend
	) => Promise<FortuneAttackResult>;
	attackTarget: (
		steamId: string,
		send?: FortuneSend
	) => Promise<FortuneAttackTargetResult>;
	build: (
		landmarkId: string,
		send?: FortuneSend
	) => Promise<FortuneBuildResult>;
	checkIn: (send?: FortuneSend) => Promise<FortuneCheckInResult>;
	leaderboard: () => Promise<FortuneLeaderboard>;
	player: (steamId: string) => Promise<FortunePlayerView>;
	raidPick: (
		spot: number,
		send?: FortuneSend
	) => Promise<FortuneRaidPickResult>;
	readHits: (send?: FortuneSend) => Promise<FortuneHitsReadResult>;
	repair: (
		landmarkId: string,
		send?: FortuneSend
	) => Promise<FortuneBuildResult>;
	spin: (bet: number, send?: FortuneSend) => Promise<FortuneSpinResult>;
	state: () => Promise<FortuneState>;
}

const BASE = "/api/fortune";

const liveApi: FortuneApi = {
	attack: (landmarkId, send) =>
		api.post(`${BASE}/attack`, { landmarkId }, send),
	attackTarget: (steamId, send) =>
		api.post(`${BASE}/attack/target`, { steamId }, send),
	build: (landmarkId, send) => api.post(`${BASE}/build`, { landmarkId }, send),
	checkIn: (send) => api.post(`${BASE}/check-in`, undefined, send),
	leaderboard: () => api.get(`${BASE}/leaderboard`),
	player: (steamId) => api.get(`${BASE}/players/${steamId}`),
	raidPick: (spot, send) => api.post(`${BASE}/raid/pick`, { spot }, send),
	readHits: (send) => api.post(`${BASE}/hits/read`, undefined, send),
	repair: (landmarkId, send) =>
		api.post(`${BASE}/repair`, { landmarkId }, send),
	spin: (bet, send) => api.post(`${BASE}/spin`, { bet }, send),
	state: () => api.get(BASE),
};

/** True for `?fixture=1` in a development build; always false in production. */
export function fortuneFixtureOn(search: string): boolean {
	return (
		process.env.NODE_ENV === "development" &&
		new URLSearchParams(search).get("fixture") === "1"
	);
}

/** The server, or the fixture when the page asks for it in a development build. */
export async function fortuneApi(): Promise<FortuneApi> {
	if (
		process.env.NODE_ENV === "development" &&
		typeof window !== "undefined" &&
		fortuneFixtureOn(window.location.search)
	) {
		const { fixtureApi } = await import("./fortune-fixture");
		return fixtureApi(window.location.search);
	}
	return liveApi;
}
