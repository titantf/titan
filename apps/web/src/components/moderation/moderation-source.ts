import { api } from "@/lib/api-client";

import { applyAction } from "./moderation-logic";
import { SAMPLE_ACTOR, sampleItems, sampleLog } from "./sample-data";
import type { ModAction, ModItem, ModLogEntry, ModPerson } from "./types";

export interface ModerationSnapshot {
	actor: ModPerson;
	items: ModItem[];
	log: ModLogEntry[];
}

/**
 * Where the console reads and writes. The console applies every action
 * locally first (optimistic) and rolls back if `act` throws.
 */
export interface ModerationSource {
	act: (ids: string[], action: ModAction) => Promise<void>;
	load: () => Promise<ModerationSnapshot>;
	/** Shown above the console, e.g. "Sample data". */
	notice?: string;
}

/**
 * Proposed API (not built yet; Engineering owns it):
 *
 * GET  /api/admin/moderation/items?view=queue|all|removed&kind&reason&q&cursor
 *      → { items: ModItem[], nextCursor, actor }  (mod+)
 * POST /api/admin/moderation/actions { ids: string[], action: ModAction }
 *      → { ok: true }  (mod+; ban stays mod+ like /admin/users/:id/ban)
 * GET  /api/admin/moderation/log?cursor → { items: ModLogEntry[], nextCursor }
 *
 * Ids are "<kind prefix>-<id>" as in ModItem.id, so one call can mix
 * threads, replies, posts and comments.
 */
export const apiSource: ModerationSource = {
	async act(ids, action) {
		await api.post("/api/admin/moderation/actions", { action, ids });
	},
	async load() {
		const [items, log] = await Promise.all([
			api.get<{ actor: ModPerson; items: ModItem[] }>(
				"/api/admin/moderation/items?view=all"
			),
			api.get<{ items: ModLogEntry[] }>("/api/admin/moderation/log"),
		]);
		return { actor: items.actor, items: items.items, log: log.items };
	},
};

/** In-memory sample data for the preview page. Changes are lost on reload. */
export function createSampleSource(now = Date.now()): ModerationSource {
	let items = sampleItems(now);
	let log = sampleLog(now);
	return {
		async act(ids, action) {
			await new Promise((r) => setTimeout(r, 200));
			const { items: nextItems, log: nextLog } = applyAction(
				items,
				ids,
				action,
				SAMPLE_ACTOR,
				Date.now()
			);
			items = nextItems;
			log = [...nextLog, ...log];
		},
		load() {
			return Promise.resolve({ actor: SAMPLE_ACTOR, items, log });
		},
		notice:
			"Sample data. Actions change this page only; nothing is sent to the site.",
	};
}
