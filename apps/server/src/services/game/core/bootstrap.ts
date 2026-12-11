// `GET /bootstrap` (ARCHITECTURE.md §7.3) and `GET /ping`: server identity,
// live tuning, the event catalogue and every registered server section. The
// ETag ignores the clock so an unchanged bootstrap answers 304.
import type { BootstrapResponse } from "@hype/game-contract";
import {
	DEFAULT_TUNING,
	eventCatalogueForPlugin,
	LIMITS,
	SECTION_ERROR,
} from "@hype/game-contract";
import { logGameError } from "./log";
import { registeredServerSections } from "./registry";
import { flatten, weakEtag } from "./snapshot";
import type { GameServerCtx } from "./types";

export function serverInfo(server: GameServerCtx) {
	return {
		capabilities: [...server.capabilities],
		id: String(server._id),
		name: server.name,
		region: server.region,
		tags: [...server.tags],
		trust: server.trust,
	};
}

export function ping(server: GameServerCtx, now = new Date()) {
	return {
		server: { id: String(server._id), name: server.name, trust: server.trust },
		serverTime: Math.floor(now.getTime() / 1000),
	};
}

export async function buildBootstrap(
	server: GameServerCtx,
	options: { log?: (m: string, e?: unknown) => void; now?: Date } = {}
): Promise<{ body: BootstrapResponse; etag: string | null }> {
	const now = options.now ?? new Date();
	const log = options.log ?? logGameError;
	let failed = false;
	const loaded = await Promise.all(
		registeredServerSections().map(async (s) => {
			try {
				const raw = await Promise.race([
					s.load({ server }),
					new Promise((_, reject) =>
						setTimeout(
							() => reject(new Error("section timeout")),
							LIMITS.sectionTimeoutMs
						)
					),
				]);
				const parsed = s.schema.safeParse(raw);
				if (!parsed.success) {
					throw parsed.error;
				}
				return [s.name, parsed.data] as const;
			} catch (error) {
				failed = true;
				log(`[game] bootstrap section ${s.name} failed`, error);
				return [s.name, { error: SECTION_ERROR }] as const;
			}
		})
	);
	const serverTime = Math.floor(now.getTime() / 1000);
	const flat: Record<string, string> = {};
	for (const [name, value] of loaded) {
		if (!(value && typeof value === "object" && "error" in value)) {
			flatten(value, name, flat);
		}
	}
	const body: BootstrapResponse = {
		api: { events: eventCatalogueForPlugin(), tuning: DEFAULT_TUNING },
		flat,
		sections: Object.fromEntries(loaded),
		server: serverInfo(server),
		serverTime,
		time: { serverTime, utcOffsetSeconds: 0 },
	};
	const etag = failed
		? null
		: weakEtag({ api: body.api, sections: body.sections, server: body.server });
	return { body, etag };
}
