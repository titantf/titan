// Cross-package lookups used by event pages: challenge sets (challenges),
// live server status (servers live state) and patch notes (social). They read
// the owning packages' models directly; tests can swap any resolver with
// `setEventIntegrations`.
import type { EventChallenge } from "@hype/contracts/events";
import {
	ChallengeCategoryModel,
	ChallengeModel,
	ChallengeSetModel,
	GameServerModel,
	mongoose,
	PatchModel,
	UserChallengeModel,
} from "@hype/db";

import { challengeRewards, setRewards } from "../challenges/views";
import { sharesLeft } from "../item-rewards/campaign";
import { liveRowOf } from "../servers/live-state/read";

export interface ChallengeSetRef {
	code: string | null;
	id: string;
	name: string;
}

export interface ChallengeSetOption extends ChallengeSetRef {
	category: string | null;
	description: string | null;
}

export interface ServerStatus {
	connecting: number;
	map: string | null;
	online: boolean;
	players: number;
	slots: number;
}

export interface PatchRef {
	banner: string;
	id: string;
	number: string;
}

export interface EventIntegrations {
	/** `viewerId`: with how far this player is. */
	challengeSet: (
		id: string,
		viewerId?: string | null
	) => Promise<EventChallenge | null>;
	challengeSets: () => Promise<ChallengeSetOption[]>;
	patch: (id: string, includeHidden: boolean) => Promise<PatchRef | null>;
	serverStatus: (ip: string) => Promise<ServerStatus | null>;
}

const orNull = (v: string | null | undefined): string | null =>
	typeof v === "string" && v.length > 0 ? v : null;

/** Options listed in the event form's challenge picker. */
const CHALLENGE_SET_OPTIONS = 500;
/** Tasks of a linked pack listed on the event page. */
const EVENT_PACK_TASKS = 50;

const OFFLINE: ServerStatus = {
	connecting: 0,
	map: null,
	online: false,
	players: 0,
	slots: 0,
};

/** How far a player is with a pack, by challenge id. Empty: not started. */
async function progressOf(
	setId: mongoose.Types.ObjectId,
	viewerId: string | null | undefined
): Promise<Map<string, { done: boolean; progress: number }>> {
	if (!(viewerId && mongoose.isValidObjectId(viewerId))) {
		return new Map();
	}
	const rows = await UserChallengeModel.find(
		{ setId, userId: viewerId },
		{ challengeId: 1, progress: 1, status: 1 }
	).lean();
	return new Map(
		rows.map((r) => [
			String(r.challengeId),
			{ done: r.status === "completed", progress: Math.max(0, r.progress) },
		])
	);
}

const defaults: EventIntegrations = {
	async challengeSet(id, viewerId) {
		if (!mongoose.isValidObjectId(id)) {
			return null;
		}
		const doc = await ChallengeSetModel.findById(id, {
			code: 1,
			description: 1,
			eventId: 1,
			expiresAt: 1,
			image: 1,
			name: 1,
			rewardPlayers: 1,
			rewardRequirement: 1,
			rewardsFrom: 1,
			unlockAt: 1,
		}).lean();
		if (!doc) {
			return null;
		}
		const tasks = await ChallengeModel.find(
			{ setId: doc._id },
			{ description: 1, name: 1, points: 1 }
		)
			.sort({ position: 1, _id: 1 })
			.limit(EVENT_PACK_TASKS)
			.lean();
		const [taskRewards, packRewards, mine] = await Promise.all([
			challengeRewards(tasks.map((t) => t._id)),
			setRewards([doc._id]),
			progressOf(doc._id, viewerId),
		]);
		// The host gives their own items: how many players they still pay.
		const left = doc.rewardsFrom
			? await sharesLeft(new Map([...taskRewards, ...packRewards]))
			: new Map<string, number>();
		const rewardsLeft = (rewardId: unknown) => {
			const n = left.get(String(rewardId));
			return n === undefined
				? {}
				: { rewardsLeft: { left: n, players: doc.rewardPlayers ?? 0 } };
		};
		const iso = (d: Date | null | undefined) =>
			d ? new Date(d).toISOString() : null;
		return {
			campaign: doc.eventId ? { joined: mine.size > 0 } : null,
			code: orNull(doc.code),
			description: doc.description ?? "",
			expiresAt: iso(doc.expiresAt),
			id: String(doc._id),
			image: doc.image ?? "",
			name: doc.name,
			required: Math.max(0, doc.rewardRequirement ?? 0),
			rewards: packRewards.get(String(doc._id)) ?? [],
			...rewardsLeft(doc._id),
			tasks: tasks.map((t) => ({
				...mine.get(String(t._id)),
				description: t.description ?? "",
				goal: t.points ?? 1,
				id: String(t._id),
				name: t.name,
				rewards: taskRewards.get(String(t._id)) ?? [],
				...rewardsLeft(t._id),
			})),
			unlockAt: iso(doc.unlockAt),
		};
	},
	async challengeSets() {
		const docs = await ChallengeSetModel.find(
			// The campaign of an event belongs to that event only (#1495).
			{ eventId: null },
			{ categoryId: 1, code: 1, description: 1, name: 1 }
		)
			.sort({ _id: -1 })
			.limit(CHALLENGE_SET_OPTIONS)
			.lean();
		const categoryIds = [...new Set(docs.map((d) => String(d.categoryId)))];
		const categories = await ChallengeCategoryModel.find(
			{ _id: { $in: categoryIds } },
			{ name: 1 }
		).lean();
		const categoryName = new Map(
			categories.map((c) => [String(c._id), c.name])
		);
		return docs.map((doc) => ({
			category: categoryName.get(String(doc.categoryId)) ?? null,
			code: orNull(doc.code),
			description: orNull(doc.description),
			id: String(doc._id),
			name: doc.name,
		}));
	},
	async patch(id, includeHidden) {
		if (!mongoose.isValidObjectId(id)) {
			return null;
		}
		const doc = await PatchModel.findById(id, {
			banner: 1,
			number: 1,
			visible: 1,
		}).lean();
		if (!doc || (doc.visible === false && !includeHidden)) {
			return null;
		}
		return {
			banner: doc.banner ?? "",
			id: String(doc._id),
			number: doc.number,
		};
	},
	/**
	 * Live state of the server registered at `ip` ("host:port"). Online only
	 * while it is up (A2S poller + plugin events; legacy always printed
	 * "Online": we report the truth). null = unknown server.
	 */
	async serverStatus(ip) {
		const server = await GameServerModel.findOne(
			{ address: ip },
			{ _id: 1 }
		).lean();
		if (!server) {
			return null;
		}
		const ping = await liveRowOf(server._id);
		if (!ping) {
			return OFFLINE;
		}
		return {
			connecting: ping.connecting,
			map: orNull(ping.map),
			online: true,
			players: ping.players,
			slots: ping.slots,
		};
	},
};

let current: EventIntegrations = defaults;

export const integrations = (): EventIntegrations => current;

/** Override some resolvers (tests). Call with no argument to restore the defaults. */
export function setEventIntegrations(partial?: Partial<EventIntegrations>) {
	current = partial ? { ...current, ...partial } : defaults;
}

/** Never let an integration failure break an event page. */
export async function safely<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
	try {
		return await fn();
	} catch {
		return fallback;
	}
}
