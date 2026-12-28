// `GET /bootstrap` (ARCHITECTURE.md §7.3) and `GET /ping`: server identity,
// live tuning, the event catalogue and every registered server section (each
// with a time limit, section-times.ts). The ETag ignores the clock so an
// unchanged bootstrap answers 304.
import {
	type BootstrapResponse,
	DEFAULT_TUNING,
	eventCatalogueForPlugin,
} from "@hype/game-contract";
import { registeredServerSections } from "./registry";
import { sectionTimes } from "./section-times";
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
	options: { now?: Date } = {}
): Promise<{ body: BootstrapResponse; etag: string | null }> {
	const now = options.now ?? new Date();
	const times = sectionTimes("bootstrap");
	const loaded = await Promise.all(
		registeredServerSections().map(async (s) => {
			const body = await times.load(s.name, s.schema, () => s.load({ server }));
			return [s.name, body] as const;
		})
	);
	times.log();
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
	const etag =
		times.missing.length > 0
			? null
			: weakEtag({
					api: body.api,
					sections: body.sections,
					server: body.server,
				});
	return { body, etag };
}
