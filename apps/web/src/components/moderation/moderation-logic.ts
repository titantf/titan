import type {
	ModAction,
	ModFilters,
	ModItem,
	ModKind,
	ModLogEntry,
	ModPerson,
	ReportReason,
} from "./types";

export const KIND_LABEL: Record<ModKind, string> = {
	comment: "Post comment",
	forum_reply: "Forum reply",
	forum_thread: "Forum thread",
	post: "Post",
	profile_comment: "Wall comment",
};

/** Filter chips, in the order staff scan them. */
export const KIND_FILTERS: { label: string; value: ModFilters["kind"] }[] = [
	{ label: "Everything", value: "any" },
	{ label: "Threads", value: "forum_thread" },
	{ label: "Forum replies", value: "forum_reply" },
	{ label: "Posts", value: "post" },
	{ label: "Comments", value: "comment" },
	{ label: "Wall", value: "profile_comment" },
];

export const REASON_LABEL: Record<ReportReason, string> = {
	cheating: "Cheating",
	harassment: "Harassment",
	hate: "Hate speech",
	nsfw: "NSFW",
	off_topic: "Off-topic",
	other: "Other",
	personal_info: "Personal info",
	scam: "Scam or phishing",
	spam: "Spam",
};

export type Severity = "high" | "medium" | "low";

export const REASON_SEVERITY: Record<ReportReason, Severity> = {
	cheating: "medium",
	harassment: "high",
	hate: "high",
	nsfw: "high",
	off_topic: "low",
	other: "low",
	personal_info: "high",
	scam: "high",
	spam: "medium",
};

const SEVERITY_WEIGHT: Record<Severity, number> = {
	high: 5,
	low: 1,
	medium: 3,
};

/** Reasons in the order the remove menu lists them. */
export const REMOVE_REASONS: ReportReason[] = [
	"spam",
	"harassment",
	"hate",
	"nsfw",
	"scam",
	"personal_info",
	"cheating",
	"off_topic",
	"other",
];

export const MUTE_DAYS = [1, 3, 7, 30] as const;
export const BAN_DAYS = [
	{ days: 1, label: "1 day" },
	{ days: 7, label: "7 days" },
	{ days: 30, label: "30 days" },
	{ days: 0, label: "Permanent" },
] as const;

/** Distinct reasons on an item, most reported first. */
export function reasonCounts(
	item: Pick<ModItem, "reports">
): { count: number; reason: ReportReason }[] {
	const counts = new Map<ReportReason, number>();
	for (const r of item.reports) {
		counts.set(r.reason, (counts.get(r.reason) ?? 0) + 1);
	}
	return [...counts]
		.map(([reason, count]) => ({ count, reason }))
		.sort(
			(a, b) =>
				b.count - a.count ||
				SEVERITY_WEIGHT[REASON_SEVERITY[b.reason]] -
					SEVERITY_WEIGHT[REASON_SEVERITY[a.reason]]
		);
}

/** The worst reason reported on the item (drives the row colour). */
export function itemSeverity(item: Pick<ModItem, "reports">): Severity | null {
	let worst: Severity | null = null;
	for (const r of item.reports) {
		const s = REASON_SEVERITY[r.reason];
		if (!worst || SEVERITY_WEIGHT[s] > SEVERITY_WEIGHT[worst]) {
			worst = s;
		}
	}
	return worst;
}

const HOUR = 3_600_000;

/**
 * Queue order: severity times distinct reporters, plus a little for waiting
 * time (one point every 6 hours, capped at a day) so nothing rots at the
 * bottom. Repeat offenders float up a bit.
 */
export function priority(item: ModItem, now: number): number {
	const reporters = new Set(item.reports.map((r) => r.reporter.id)).size;
	const worst = itemSeverity(item);
	const weight = worst ? SEVERITY_WEIGHT[worst] : 0;
	const oldest = Math.min(
		...item.reports.map((r) => new Date(r.createdAt).getTime()),
		now
	);
	const waiting = Math.min((now - oldest) / (6 * HOUR), 4);
	const history = Math.min(item.author.record.removals, 3) * 0.5;
	return weight * reporters + waiting + history;
}

/** Waiting for a decision: visible, reported, not yet kept. */
export const isWaiting = (item: ModItem): boolean =>
	item.status === "visible" &&
	item.reports.length > 0 &&
	!item.reportsDismissed;

function matchesQuery(item: ModItem, q: string): boolean {
	const needle = q.trim().toLowerCase();
	if (!needle) {
		return true;
	}
	return [item.title ?? "", item.body, item.author.name, item.context.label]
		.join("\n")
		.toLowerCase()
		.includes(needle);
}

/** Items for the current view and filters, in display order. */
export function visibleItems(
	items: readonly ModItem[],
	filters: ModFilters,
	now: number
): ModItem[] {
	const list = items.filter((item) => {
		if (filters.view === "queue" && !isWaiting(item)) {
			return false;
		}
		if (filters.view === "removed" && item.status !== "removed") {
			return false;
		}
		if (filters.kind !== "any" && item.kind !== filters.kind) {
			return false;
		}
		if (
			filters.reason !== "any" &&
			!item.reports.some((r) => r.reason === filters.reason) &&
			item.removal?.reason !== filters.reason
		) {
			return false;
		}
		return matchesQuery(item, filters.q);
	});
	if (filters.view === "queue") {
		return list.sort((a, b) => priority(b, now) - priority(a, now));
	}
	if (filters.view === "removed") {
		return list.sort(
			(a, b) =>
				new Date(b.removal?.at ?? 0).getTime() -
				new Date(a.removal?.at ?? 0).getTime()
		);
	}
	return list.sort(
		(a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
	);
}

export interface ModCounts {
	all: number;
	/** Oldest waiting report, ms since epoch, or null when the queue is clear. */
	oldestWaiting: number | null;
	removed: number;
	waiting: number;
}

export function countItems(items: readonly ModItem[]): ModCounts {
	let waiting = 0;
	let removed = 0;
	let oldestWaiting: number | null = null;
	for (const item of items) {
		if (item.status === "removed") {
			removed += 1;
		}
		if (isWaiting(item)) {
			waiting += 1;
			for (const r of item.reports) {
				const t = new Date(r.createdAt).getTime();
				oldestWaiting = oldestWaiting === null ? t : Math.min(oldestWaiting, t);
			}
		}
	}
	return { all: items.length, oldestWaiting, removed, waiting };
}

/** Which actions make sense for this item right now. */
export function availableActions(item: ModItem): Set<ModAction["type"]> {
	const out = new Set<ModAction["type"]>(["warn", "mute", "ban"]);
	if (item.status === "visible") {
		out.add("remove");
		if (item.reports.length > 0 && !item.reportsDismissed) {
			out.add("dismiss");
		}
		if (item.kind === "forum_thread") {
			out.add("lock");
			out.add("pin");
		}
	} else {
		out.add("restore");
	}
	if (item.author.record.banned) {
		out.delete("ban");
		out.delete("mute");
	}
	return out;
}

const shortLabel = (item: ModItem): string => {
	const text = item.title ?? item.body;
	return text.length > 60 ? `${text.slice(0, 57)}...` : text;
};

function actionDetail(action: ModAction): string {
	switch (action.type) {
		case "remove":
			return [REASON_LABEL[action.reason], action.note]
				.filter(Boolean)
				.join(": ");
		case "mute":
			return `${action.days} ${action.days === 1 ? "day" : "days"}${action.note ? `: ${action.note}` : ""}`;
		case "ban":
			return `${action.days === 0 ? "Permanent" : `${action.days} days`}: ${action.reason}`;
		case "warn":
			return action.message;
		case "lock":
			return action.locked ? "Locked" : "Unlocked";
		case "pin":
			return action.pinned ? "Pinned" : "Unpinned";
		case "dismiss":
			return "Kept, reports closed";
		case "restore":
			return "Restored";
		default:
			return "";
	}
}

function applyOne(
	item: ModItem,
	action: ModAction,
	actor: ModPerson,
	at: string
): ModItem {
	switch (action.type) {
		case "remove":
			return {
				...item,
				author: {
					...item.author,
					record: {
						...item.author.record,
						removals: item.author.record.removals + 1,
					},
				},
				removal: { at, by: actor, note: action.note, reason: action.reason },
				status: "removed",
			};
		case "restore":
			return {
				...item,
				author: {
					...item.author,
					record: {
						...item.author.record,
						removals: Math.max(0, item.author.record.removals - 1),
					},
				},
				removal: null,
				reportsDismissed: true,
				status: "visible",
			};
		case "dismiss":
			return { ...item, reportsDismissed: true };
		case "lock":
			return { ...item, locked: action.locked };
		case "pin":
			return { ...item, pinned: action.pinned };
		default:
			return item;
	}
}

function applyToAuthor(
	item: ModItem,
	action: ModAction,
	nowMs: number
): ModItem {
	const { record } = item.author;
	switch (action.type) {
		case "warn":
			return {
				...item,
				author: {
					...item.author,
					record: { ...record, warnings: record.warnings + 1 },
				},
			};
		case "mute":
			return {
				...item,
				author: {
					...item.author,
					record: {
						...record,
						mutedUntil: new Date(nowMs + action.days * 24 * HOUR).toISOString(),
					},
				},
			};
		case "ban":
			return {
				...item,
				author: {
					...item.author,
					record: { ...record, banned: true, bans: record.bans + 1 },
				},
			};
		default:
			return item;
	}
}

const AUTHOR_ACTIONS = new Set<ModAction["type"]>(["warn", "mute", "ban"]);

/**
 * Applies an action to the chosen items (and, for warn, mute and ban, to
 * every item by the same authors) and returns the log lines. Pure: the
 * sample source and optimistic updates both use it.
 */
export function applyAction(
	items: readonly ModItem[],
	ids: readonly string[],
	action: ModAction,
	actor: ModPerson,
	nowMs: number
): { items: ModItem[]; log: ModLogEntry[] } {
	const at = new Date(nowMs).toISOString();
	const chosen = new Set(ids);
	const targets = items.filter(
		(i) => chosen.has(i.id) && availableActions(i).has(action.type)
	);
	const log: ModLogEntry[] = [];

	if (AUTHOR_ACTIONS.has(action.type)) {
		const authors = new Map(targets.map((t) => [t.author.id, t]));
		for (const [authorId, t] of authors) {
			log.push({
				action: action.type,
				actor,
				at,
				detail: actionDetail(action),
				id: `${nowMs}-${action.type}-${authorId}`,
				target: { id: t.id, kind: t.kind, label: t.author.name },
			});
		}
		return {
			items: items.map((i) =>
				authors.has(i.author.id) ? applyToAuthor(i, action, nowMs) : i
			),
			log,
		};
	}

	const targetIds = new Set(targets.map((t) => t.id));
	for (const t of targets) {
		log.push({
			action: action.type,
			actor,
			at,
			detail: actionDetail(action),
			id: `${nowMs}-${action.type}-${t.id}`,
			target: { id: t.id, kind: t.kind, label: shortLabel(t) },
		});
	}
	return {
		items: items.map((i) =>
			targetIds.has(i.id) ? applyOne(i, action, actor, at) : i
		),
		log,
	};
}

/** The action that undoes `action`, when there is a simple one. */
export function undoOf(action: ModAction): ModAction | null {
	switch (action.type) {
		case "remove":
			return { type: "restore" };
		case "lock":
			return { locked: !action.locked, type: "lock" };
		case "pin":
			return { pinned: !action.pinned, type: "pin" };
		default:
			return null;
	}
}

export type KeyCommand =
	| "next"
	| "prev"
	| "select"
	| "remove"
	| "keep"
	| "lock"
	| "search"
	| "open";

/** Single-key shortcuts for the queue (ignored while typing). */
export const KEYS: Record<string, KeyCommand> = {
	"/": "search",
	j: "next",
	k: "prev",
	l: "lock",
	o: "open",
	r: "remove",
	x: "select",
	y: "keep",
};

/** Next item to show after `id` leaves the list (stay in place, else step back). */
export function nextAfter(
	list: readonly ModItem[],
	removedIds: readonly string[],
	currentId: string | null
): string | null {
	if (!currentId) {
		return list[0]?.id ?? null;
	}
	const gone = new Set(removedIds);
	const index = list.findIndex((i) => i.id === currentId);
	if (index === -1) {
		return list[0]?.id ?? null;
	}
	if (!gone.has(currentId)) {
		return currentId;
	}
	for (let i = index + 1; i < list.length; i += 1) {
		if (!gone.has(list[i].id)) {
			return list[i].id;
		}
	}
	for (let i = index - 1; i >= 0; i -= 1) {
		if (!gone.has(list[i].id)) {
			return list[i].id;
		}
	}
	return null;
}
