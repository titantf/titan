// Reads `sm plugins list` back from a test server's console
// (titantf/titan#667): the proof that the setup worked.
import { randomBytes } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

import { hostCall } from "../hosts/client";
import type { HostTarget } from "../hosts/targets";

const CONSOLE_LINES = 400;
const TRIES = 10;
/** Between two looks at the console; a test makes it short. */
export const consoleWait = { ms: 2000 };

/** `  02 "Titan Chat" (3.2.5) by Titan`, or with `<Failed>` before the name. */
const PLUGIN_RE = /^\s*\d+\s+(?:<([^<>]{1,40})>\s+)?"([^"]{1,100})"(.*)$/;
const BROKEN_RE = /^(?:Bad Load|Error|Failed)$/i;
const TITAN_RE = /titan/i;

export interface PluginList {
	/** Names of the plugins that did not start. */
	broken: string[];
	running: number;
	/** How many of the running ones are Titan's. */
	titan: number;
}

export function parsePluginList(lines: readonly string[]): PluginList {
	const list: PluginList = { broken: [], running: 0, titan: 0 };
	for (const line of lines) {
		const [, state = "", name = "", rest = ""] = PLUGIN_RE.exec(line) ?? [];
		if (!name) {
			continue;
		}
		if (BROKEN_RE.test(state)) {
			list.broken.push(name);
		} else if (!state) {
			list.running += 1;
			list.titan += TITAN_RE.test(`${name}${rest}`) ? 1 : 0;
		}
	}
	return list;
}

/** The plugins the game says it runs; null when its console does not answer. */
export async function readPlugins(
	target: HostTarget,
	signal: AbortSignal
): Promise<PluginList | null> {
	const mark = randomBytes(4).toString("hex");
	const [start, end] = [`titan-start-${mark}`, `titan-end-${mark}`];
	for (const command of [`echo ${start}`, "sm plugins list", `echo ${end}`]) {
		// biome-ignore lint/performance/noAwaitInLoops: the console runs them in this order
		await hostCall(target, "POST", "/command", { json: { command }, signal });
	}
	for (let i = 0; i < TRIES; i += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: the game needs a moment to answer
		await sleep(consoleWait.ms, undefined, { signal });
		const { lines = [] } = await hostCall<{ lines?: unknown[] }>(
			target,
			"GET",
			"/console",
			{ query: { lines: CONSOLE_LINES }, signal }
		);
		const text = lines.filter((line) => typeof line === "string");
		const from = text.findLastIndex((line) => line.includes(start));
		const to = text.findLastIndex((line) => line.includes(end));
		if (from >= 0 && to > from) {
			const list = parsePluginList(text.slice(from + 1, to));
			if (list.running + list.broken.length > 0) {
				return list;
			}
		}
	}
	return null;
}
