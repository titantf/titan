// The parts of packages/site the launcher draws parties and who wants to play
// what with (#2202), declared as in site-modules.d.ts.

declare module "@hype/site/components/servers/challenge-now/challenge-bar" {
	import type { ComponentType } from "react";

	export const ChallengeBar: ComponentType;
}

declare module "@hype/site/components/servers/challenge-now/challenge-model" {
	import type { ChallengeState } from "@hype/contracts/challenge-now";

	export function isAsked(state: ChallengeState | null | undefined): boolean;
}

declare module "@hype/site/components/servers/challenge-now/use-challenge" {
	import type { ChallengeState } from "@hype/contracts/challenge-now";
	import type { UseQueryResult } from "@tanstack/react-query";

	export function useChallenge(options: {
		ask: boolean;
		poll?: boolean;
	}): UseQueryResult<ChallengeState>;
}

declare module "@hype/site/components/servers/interested/interested-model" {
	import type { InterestedState } from "@hype/contracts/interested";

	export function needLine(
		state: Pick<InterestedState, "count" | "needed"> &
			Partial<Pick<InterestedState, "on">>
	): string;
}

declare module "@hype/site/components/servers/interested/use-interested" {
	import type { InterestedState } from "@hype/contracts/interested";
	import type { UseQueryResult } from "@tanstack/react-query";

	/** `target` is an `interestedKey`. */
	export function useInterested(
		target: string
	): UseQueryResult<InterestedState>;
}

declare module "@hype/site/components/servers/interested/want-button" {
	import type { InterestedState } from "@hype/contracts/interested";
	import type { ComponentType } from "react";

	export const WantButton: ComponentType<{
		className?: string;
		look?: "lobby" | "page" | "row";
		state: InterestedState;
	}>;
}

declare module "@hype/site/components/servers/interested/want-list" {
	import type { ComponentType } from "react";

	export const PickButton: ComponentType;
	export const WantItems: ComponentType<{ look?: "card" | "page" }>;
}

declare module "@hype/site/components/servers/party/party-bar" {
	import type { ComponentType } from "react";

	export const PartyBar: ComponentType<{ unread: number }>;
}

declare module "@hype/site/components/servers/party/use-party" {
	import type { PartyState } from "@hype/contracts/party";
	import type { UseQueryResult } from "@tanstack/react-query";

	export function useParty(options?: {
		poll?: boolean;
	}): UseQueryResult<PartyState>;
}

declare module "@hype/site/components/servers/queue/queue-model" {
	import type { ServerQueueState } from "@hype/contracts/server-queue";

	export function isQueued(state: ServerQueueState | null | undefined): boolean;
}

declare module "@hype/site/components/servers/queue/use-queue" {
	import type { ServerQueueState } from "@hype/contracts/server-queue";
	import type { UseQueryResult } from "@tanstack/react-query";

	export function useServerQueue(options: {
		ask: boolean;
		poll?: boolean;
	}): UseQueryResult<ServerQueueState>;
}

declare module "@hype/site/components/servers/queue/queue-bar" {
	import type { ComponentType } from "react";

	export const QueueBar: ComponentType;
}

declare module "@hype/site/lib/ping/grade" {
	export type PingGrade = "great" | "good" | "fair" | "high";

	export function gradePing(ms: number): PingGrade;
	export function gradeInfo(grade: PingGrade): {
		bars: 1 | 2 | 3 | 4;
		label: string;
		note: string;
	};
}
