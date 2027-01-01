// What a report of play time looks up that need not be part of its transaction
// (#1459). Inside a transaction the reads wait for each other, one after
// another. Here they run side by side, just before it starts, like the profile
// of the event.
//
// Only for what may be a moment old: the days before today, the pet they wear,
// whether the starting credits still wait. Anything that is paid is checked
// again by its own write. A handler that finds no early answer (an event of
// another type, a website action) reads it in its transaction as before.
import { countersDelta } from "@hype/game-contract";

import type { GameProfile, GameServerCtx, ObjectId } from "./types";

/** The report that is about to be saved. */
interface EarlyAt {
	profile: GameProfile | null;
	receivedAt: Date;
	server: GameServerCtx;
	steamId: string;
	userId: ObjectId | null;
}

/** One read; the object is also the key of its answer. */
export interface EarlyRead<T> {
	load: (at: EarlyAt) => Promise<T>;
}

export type EarlyAnswers = ReadonlyMap<EarlyRead<unknown>, unknown>;

const reads = new Set<EarlyRead<unknown>>();

/** Run `read` before the transaction of every report with play time. */
export function registerEarlyRead(read: EarlyRead<unknown>): void {
	reads.add(read);
}

const PLAY_PREFIX = "playtime:";

const bringsPlay = (payload: unknown): boolean =>
	(payload as { counters: { key: string }[] }).counters.some(({ key }) =>
		key.startsWith(PLAY_PREFIX)
	);

/** The early answers for this event; undefined when it is no report of play time. */
export async function readEarly(
	type: string,
	payload: unknown,
	at: Omit<EarlyAt, "steamId"> & { steamId: string | null }
): Promise<EarlyAnswers | undefined> {
	const { steamId } = at;
	if (!(steamId && type === countersDelta.type && bringsPlay(payload))) {
		return;
	}
	return new Map(
		await Promise.all(
			[...reads].map(
				async (read) => [read, await read.load({ ...at, steamId })] as const
			)
		)
	);
}

/** The early answer of `read`, or undefined when this event has none. */
export const earlyAnswer = <T>(
	ctx: { readonly early?: EarlyAnswers },
	read: EarlyRead<T>
): T | undefined => ctx.early?.get(read) as T | undefined;
