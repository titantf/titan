// Cross-package lookups used by event pages: challenge sets (challenges),
// live server status (servers live state) and patch notes (social). They read
// the owning packages' models directly; tests can swap any resolver with
// `setEventIntegrations`.
import {
	ChallengeCategoryModel,
	ChallengeSetModel,
	GameServerModel,
	mongoose,
	PatchModel,
} from "@hype/db";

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
	challengeSet: (id: string) => Promise<ChallengeSetRef | null>;
	challengeSets: () => Promise<ChallengeSetOption[]>;
	patch: (id: string, includeHidden: boolean) => Promise<PatchRef | null>;
	serverStatus: (ip: string) => Promise<ServerStatus | null>;
}

const orNull = (v: string | null | undefined): string | null =>
	typeof v === "string" && v.length > 0 ? v : null;

/** Options listed in the event form's challenge picker. */
const CHALLENGE_SET_OPTIONS = 500;

const OFFLINE: ServerStatus = {
	connecting: 0,
	map: null,
	online: false,
	players: 0,
	slots: 0,
};

const defaults: EventIntegrations = {
	async challengeSet(id) {
		if (!mongoose.isValidObjectId(id)) {
			return null;
		}
		const doc = await ChallengeSetModel.findById(id, {
			code: 1,
			name: 1,
		}).lean();
		return doc
			? { code: orNull(doc.code), id: String(doc._id), name: doc.name }
			: null;
	},
	async challengeSets() {
		const docs = await ChallengeSetModel.find(
			{},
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
