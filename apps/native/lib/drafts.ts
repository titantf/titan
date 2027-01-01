// Text a player has written but not posted yet, kept on the phone so it is
// still there after the app closed. One draft per account and box.
// Platform-free (bun-tested); `hooks/use-draft.ts` wires AsyncStorage.

const PREFIX = "hype.draft.v1:";

/** The fields of a draft: texts and lists of ids. */
export type DraftFields = Record<string, string | string[]>;

export interface DraftStorage {
	getItem: (key: string) => Promise<string | null>;
	removeItem: (key: string) => Promise<void>;
	setItem: (key: string, value: string) => Promise<void>;
}

export const draftKey = (userId: string, box: string): string =>
	`${PREFIX}${userId}:${box}`;

const isBlank = (draft: DraftFields): boolean =>
	Object.values(draft).every((value) =>
		typeof value === "string" ? value.trim() === "" : value.length === 0
	);

const isTextList = (value: unknown): value is string[] =>
	Array.isArray(value) && value.every((entry) => typeof entry === "string");

/** The saved draft with the fields of `empty`, or null when there is none. */
export async function loadDraft<T extends DraftFields>(
	storage: DraftStorage,
	key: string,
	empty: T
): Promise<T | null> {
	try {
		const raw: unknown = JSON.parse((await storage.getItem(key)) ?? "null");
		if (typeof raw !== "object" || raw === null) {
			return null;
		}
		const saved = raw as Record<string, unknown>;
		const fields = Object.entries(empty).map(([name, blank]) => {
			const value = saved[name];
			const fits =
				typeof blank === "string"
					? typeof value === "string"
					: isTextList(value);
			return [name, fits ? value : blank];
		});
		const draft = Object.fromEntries(fields) as T;
		return isBlank(draft) ? null : draft;
	} catch {
		return null;
	}
}

/** Keep the draft; one with nothing in it is removed. */
export async function saveDraft(
	storage: DraftStorage,
	key: string,
	draft: DraftFields
): Promise<void> {
	try {
		await (isBlank(draft)
			? storage.removeItem(key)
			: storage.setItem(key, JSON.stringify(draft)));
	} catch {
		// Not saved: the text is still on the screen.
	}
}

/** The texts of a draft that were sent, by field. */
export type SentTexts = Record<string, string>;

/** Whether the box still holds the texts that were sent, and no newer ones. */
export const holdsSent = (draft: DraftFields, sent: SentTexts): boolean =>
	Object.entries(sent).every(([name, text]) => {
		const value = draft[name];
		return typeof value === "string" && value.trim() === text.trim();
	});

/** Remove the saved copy of what is sent now, but nothing newer. */
export async function dropSent(
	storage: DraftStorage,
	key: string,
	sent: SentTexts
): Promise<void> {
	try {
		const saved: unknown = JSON.parse((await storage.getItem(key)) ?? "null");
		if (
			typeof saved === "object" &&
			saved !== null &&
			holdsSent(saved as DraftFields, sent)
		) {
			await storage.removeItem(key);
		}
	} catch {
		// It stays saved: the player can delete it.
	}
}

/** Save the draft unless its box holds something newer: then false. */
export async function keepDraft(
	storage: DraftStorage,
	key: string,
	draft: DraftFields
): Promise<boolean> {
	try {
		if (isBlank(draft) || (await storage.getItem(key))) {
			return false;
		}
		await storage.setItem(key, JSON.stringify(draft));
		return true;
	} catch {
		return false;
	}
}

const THREADS = "/api/forum/threads";
const COMMENTS = /^\/api\/forum\/threads\/([^/]+)\/comments$/;

/** The box a forum post was written in, with its fields (null: no post). */
function postedDraft(req: {
	body?: unknown;
	method: string;
	path: string;
}): { box: string; draft: DraftFields } | null {
	if (req.method !== "POST" || typeof req.body !== "object" || !req.body) {
		return null;
	}
	const sent = req.body as {
		allowReactions?: boolean;
		content?: string;
		message?: string;
		replyTo?: string | null;
		tagIds?: string[];
		title?: string;
	};
	if (req.path === THREADS) {
		const { message = "", tagIds = [], title = "" } = sent;
		const reactions = sent.allowReactions === false ? "off" : "";
		return { box: "thread", draft: { message, reactions, tagIds, title } };
	}
	const thread = COMMENTS.exec(req.path)?.[1];
	if (!thread) {
		return null;
	}
	const { content: text = "", replyTo } = sent;
	return {
		box: `comment.${decodeURIComponent(thread)}`,
		draft: {
			replyToId: replyTo ?? "",
			// The post holds no name.
			replyToName: replyTo ? "a comment" : "",
			text,
		},
	};
}

/**
 * A post that waited for a connection and was refused after a restart: its
 * text goes back into its box, unless something newer is written there.
 */
export async function restorePosted(
	storage: DraftStorage,
	userId: string,
	req: { body?: unknown; method: string; path: string }
): Promise<boolean> {
	const posted = postedDraft(req);
	return posted
		? await keepDraft(storage, draftKey(userId, posted.box), posted.draft)
		: false;
}

/** Forget every draft on this phone (sign-out, another account). */
export async function clearDrafts(storage: {
	getAllKeys: () => Promise<readonly string[]>;
	multiRemove: (keys: string[]) => Promise<void>;
}): Promise<void> {
	const keys = await storage.getAllKeys();
	const drafts = keys.filter((key) => key.startsWith(PREFIX));
	if (drafts.length > 0) {
		await storage.multiRemove(drafts);
	}
}
