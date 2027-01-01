import { api } from "@/lib/api-client";

import type {
	AdminFeed,
	FeedDraft,
	FeedsSnapshot,
	FeedTestResult,
} from "./types";

/** Where the "News feeds" page reads and writes. */
export interface FeedsSource {
	create: (draft: FeedDraft) => Promise<AdminFeed>;
	load: () => Promise<FeedsSnapshot>;
	/** A line above the page; the dev preview says it draws sample data. */
	notice?: string;
	remove: (id: string, removePosts: boolean) => Promise<void>;
	setPaused: (id: string, paused: boolean) => Promise<void>;
	/** Fetches the feed once. Posts nothing, saves nothing. */
	test: (url: string) => Promise<FeedTestResult>;
	/** `changes`: only what the form changed, so it undoes nobody else's edit. */
	update: (id: string, changes: Partial<FeedDraft>) => Promise<AdminFeed>;
	/** Stores a picture on the media storage and returns its address. */
	uploadPicture: (file: File) => Promise<string>;
}

/**
 * The staff API (apps/server/src/routes/admin/feeds.ts). All admin+, and
 * every call that changes something writes one line to the staff audit log:
 *
 * GET    /api/admin/feeds              → FeedsSnapshot (feeds + their log lines)
 * POST   /api/admin/feeds/test { url } → FeedTestResult  (logged as feeds.test)
 * POST   /api/admin/feeds  FeedDraft   → AdminFeed       (feeds.create)
 * PATCH  /api/admin/feeds/:id  part of FeedDraft | { paused } (feeds.update / .pause / .resume)
 * DELETE /api/admin/feeds/:id { removePosts }            (feeds.delete)
 * POST   /api/admin/feeds/picture  (form: file) → { url } on the media storage
 */
export const apiFeedsSource: FeedsSource = {
	create: (draft) => api.post<AdminFeed>("/api/admin/feeds", draft),
	load: () => api.get<FeedsSnapshot>("/api/admin/feeds"),
	remove: async (id, removePosts) => {
		await api.delete(`/api/admin/feeds/${id}`, { removePosts });
	},
	setPaused: async (id, paused) => {
		await api.patch(`/api/admin/feeds/${id}`, { paused });
	},
	test: (url) => api.post<FeedTestResult>("/api/admin/feeds/test", { url }),
	update: (id, changes) =>
		api.patch<AdminFeed>(`/api/admin/feeds/${id}`, changes),
	uploadPicture: async (file) => {
		const form = new FormData();
		form.set("file", file);
		const { url } = await api.post<{ url: string }>(
			"/api/admin/feeds/picture",
			form
		);
		return url;
	},
};
