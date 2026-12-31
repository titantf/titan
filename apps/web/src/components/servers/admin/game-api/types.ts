import type { StaffServerPlace } from "@hype/contracts/staff-server-place";

// Response shapes of the staff game API (`/api/game/v1/admin/*`,
// docs/game/ARCHITECTURE.md §8) as this panel reads them.

/** Trust tiers of a game server (`TRUST_TIERS`, @hype/game-contract). */
export const TRUST_TIERS = ["official", "community", "dev"] as const;
export type TrustTier = (typeof TRUST_TIERS)[number];

export interface RegistryServer {
	address: string;
	id: string;
	/** Its number ("3"), not its name. */
	label: string;
	place: StaffServerPlace;
}

/** "3 titan.tf HK 2 | MvM"; the address for a server without a name. */
export const serverTitle = ({ label, place }: RegistryServer) =>
	label ? `${label} ${place.name}` : place.name;

export interface SyncInstall {
	firstSeenAt: string;
	installId: string;
	lagSeconds: number | null;
	lastBatchAt: string | null;
	lastSeq: number | null;
	/** Outbox health from the latest heartbeat (null for older plugins). */
	outbox?: {
		at: string | null;
		breaker: string;
		deadLetter24h: number;
		depth: number;
		oldestAgeS: number;
	} | null;
	pluginVersion: string;
	supersededAt: string | null;
}

export interface SyncView {
	alerts: {
		createdAt: string;
		id: string;
		kind: string;
		message: string;
		steamId: string | null;
	}[];
	budgets: {
		limits: Record<string, number>;
		usedThisHour: Record<string, number>;
	};
	capabilities: string[];
	installs: SyncInstall[];
	lastHour: Record<string, number>;
	openSessions: number;
	suspendedAt?: string | null;
	suspendReason?: string;
	trust: TrustTier;
}

export interface GameEventRow {
	clamped: boolean;
	class: string;
	code: string | null;
	eventId: string;
	gapSkipped: boolean;
	id: string;
	message: string | null;
	receivedAt: string;
	status: string;
	steamId: string | null;
	type: string;
}
