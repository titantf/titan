// Counts who is active in the community server, for credits. It keeps, per
// five minutes and channel, only the ids of the people who wrote something:
// never what they wrote (the MESSAGE_CONTENT intent is not asked for) and
// never how much. A channel counts when at least two people wrote in it in
// the same five minutes, so nobody earns by writing to themselves. Finished
// slots go to the backend, which knows the links, the caps and the rates.
import type { BackendPost } from "./backend-post";
import { field, snowflake, USER_MESSAGE_TYPES } from "./dm-reply";

/** Same length as the backend's ACTIVITY_SLOT_MS. */
export const SLOT_MS = 5 * 60_000;
/** The backend pays nothing for older slots. */
const MAX_SLOTS_KEPT = 12;
const MIN_PEOPLE = 2;
/** The most people one report names, as the backend allows. */
const MAX_USERS = 200;
/** People counted per slot; a raid cannot fill the memory. */
const MAX_TRACKED = 5000;

export interface ActivityDeps {
	backend: BackendPost;
	guildId: string;
	log: (line: string) => void;
	now?: () => number;
}

export interface ActivityCounter {
	/**
	 * Sends every finished slot, with `open` also the running one: at a stop,
	 * when nothing is counted any more. The backend pays a member once per slot,
	 * so what the next process counts in the same slot adds only new members.
	 * Never throws; a failed one is sent again.
	 */
	flush: (open?: boolean) => Promise<void>;
	/** Gateway dispatch events (GatewayOptions.onEvent). */
	onEvent: (type: string, data: unknown) => void;
}

interface Slot {
	channels: Map<string, Set<string>>;
	tracked: number;
}

export function createActivityCounter(deps: ActivityDeps): ActivityCounter {
	const now = deps.now ?? Date.now;
	const slots = new Map<number, Slot>();
	let problem = "";

	const current = () => Math.floor(now() / SLOT_MS);

	function count(channelId: string, userId: string): void {
		const key = current();
		const slot = slots.get(key) ?? { channels: new Map(), tracked: 0 };
		slots.set(key, slot);
		const people = slot.channels.get(channelId) ?? new Set<string>();
		if (people.has(userId) || slot.tracked >= MAX_TRACKED) {
			return;
		}
		slot.channels.set(channelId, people.add(userId));
		slot.tracked += 1;
	}

	const activeIn = (slot: Slot): string[] => [
		...new Set(
			[...slot.channels.values()]
				.filter((people) => people.size >= MIN_PEOPLE)
				.flatMap((people) => [...people])
		),
	];

	async function send(key: number, users: string[]): Promise<void> {
		for (let i = 0; i < users.length; i += MAX_USERS) {
			// biome-ignore lint/performance/noAwaitInLoops: one report at a time
			const answer = (await deps.backend("/activity", {
				slot: key,
				users: users.slice(i, i + MAX_USERS),
			})) as { enabled?: unknown } | null;
			if (answer?.enabled !== true) {
				throw new Error("off in the backend (DISCORD_ACTIVITY_CREDITS)");
			}
		}
	}

	return {
		async flush(open = false) {
			const running = current();
			for (const [key, slot] of [...slots]) {
				if (key >= running && !open) {
					continue;
				}
				try {
					if (running - key <= MAX_SLOTS_KEPT) {
						// biome-ignore lint/performance/noAwaitInLoops: oldest slot first
						await send(key, activeIn(slot));
						problem = "";
					}
					slots.delete(key);
				} catch (err) {
					const reason = err instanceof Error ? err.message : "error";
					if (reason !== problem) {
						problem = reason;
						deps.log(`presence: activity is waiting: ${reason}`);
					}
					return;
				}
			}
		},
		onEvent(type, data) {
			if (
				type !== "MESSAGE_CREATE" ||
				field(data, "guild_id") !== deps.guildId ||
				field(data, "webhook_id")
			) {
				return;
			}
			const author = field(data, "author");
			const userId = snowflake(field(author, "id"));
			const channelId = snowflake(field(data, "channel_id"));
			const kind = field(data, "type");
			if (
				userId &&
				channelId &&
				field(author, "bot") !== true &&
				field(author, "system") !== true &&
				typeof kind === "number" &&
				USER_MESSAGE_TYPES.has(kind)
			) {
				count(channelId, userId);
			}
		},
	};
}
