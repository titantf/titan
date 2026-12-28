// The parts (sections) of a player snapshot or a bootstrap answer: each has a
// time limit, and one line per answer in the log says which ones are missing,
// which ones were slow, how long each took and why it failed (#3454). Inside a
// request the line is the `message` of the request's own event.
import { LIMITS, SECTION_ERROR } from "@hype/game-contract";
import { z } from "zod";

import { logEvent } from "../../../lib/request-log";

/** From here on a part is named in the log, although it came in time. */
export const SLOW_SECTION_MS = 500;

const TIMEOUT = "section timeout";
const REASON_MAX = 160;
/** SteamIDs and other long numbers: a reason says what broke, not for whom. */
const LONG_NUMBER = /\d{6,}/g;

export interface SectionTime {
	ms: number;
	name: string;
}

export interface MissingSection extends SectionTime {
	reason: string;
}

async function withinLimit(work: unknown, ms: number): Promise<unknown> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			work,
			new Promise((_, reject) => {
				timer = setTimeout(() => reject(new Error(TIMEOUT)), ms);
			}),
		]);
	} finally {
		clearTimeout(timer);
	}
}

const masked = (text: string): string => text.replace(LONG_NUMBER, "#");

/** The error for the log, with its stack and without long numbers. */
function maskedError(error: unknown): Error {
	const real = error instanceof Error ? error : new Error(String(error));
	const copy = new Error(masked(real.message));
	copy.name = real.name;
	copy.stack = masked(real.stack ?? "");
	return copy;
}

function reasonOf(error: unknown): string {
	let text = error instanceof Error ? error.message : String(error);
	if (error instanceof z.ZodError) {
		const path = error.issues[0]?.path.map(String).join(".");
		text = `wrong value at ${path || "the top"}`;
	}
	return masked(text).slice(0, REASON_MAX);
}

const slowestFirst = <T extends SectionTime>(parts: readonly T[]): T[] =>
	[...parts].sort((a, b) => b.ms - a.ms);

/** `[game] snapshot parts missing: quests 2001 ms (section timeout); slow: stats 1400 ms` */
export function sectionLine(
	kind: string,
	missing: readonly MissingSection[],
	slow: readonly SectionTime[]
): string {
	const lists: string[] = [];
	if (missing.length > 0) {
		const names = slowestFirst(missing).map(
			(p) => `${p.name} ${p.ms} ms (${p.reason})`
		);
		lists.push(`missing: ${names.join(", ")}`);
	}
	if (slow.length > 0) {
		const names = slowestFirst(slow).map((p) => `${p.name} ${p.ms} ms`);
		lists.push(`slow: ${names.join(", ")}`);
	}
	return `[game] ${kind} parts ${lists.join("; ")}`;
}

/** The parts of one answer. `load` each of them, then `log` once. */
export function sectionTimes(
	kind: "bootstrap" | "snapshot",
	limits: { limitMs?: number; slowMs?: number } = {}
) {
	const limitMs = limits.limitMs ?? LIMITS.sectionTimeoutMs;
	const slowMs = limits.slowMs ?? SLOW_SECTION_MS;
	const missing: MissingSection[] = [];
	const slow: SectionTime[] = [];
	/** The error in the log: a real one says more than a timeout next to it. */
	let cause: Error | undefined;

	/** The part's body, or the error stub when `work` failed or took too long. */
	const load = async (
		name: string,
		schema: z.ZodType,
		work: () => unknown
	): Promise<unknown> => {
		const started = performance.now();
		const took = () => Math.round(performance.now() - started);
		try {
			const body = schema.parse(await withinLimit(work(), limitMs));
			const ms = took();
			if (ms >= slowMs) {
				slow.push({ ms, name });
			}
			return body;
		} catch (error) {
			missing.push({ ms: took(), name, reason: reasonOf(error) });
			if (!cause || cause.message === TIMEOUT) {
				cause = maskedError(error);
			}
			return { error: SECTION_ERROR };
		}
	};

	/** One line for the answer; none when every part came quickly. */
	const log = (): void => {
		if (missing.length + slow.length === 0) {
			return;
		}
		const fields = {
			action: `game.${kind}.parts`,
			message: sectionLine(kind, missing, slow),
			parts: { missing, slow },
		};
		if (missing.length > 0) {
			logEvent("error", fields, cause);
		} else {
			logEvent("info", fields);
		}
	};

	return { load, log, missing, slow };
}
