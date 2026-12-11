// HUD animation scripts (scripts/hudanimations_*.txt): a list of events, each
// a list of one line commands such as `Animate Panel FgColor "Red" Linear 0 0.2`.
// The game reads them with the same tokenizer as KeyValues, one command per
// line, so the reader reuses the VDF tokens and groups them by line.

import type { Platform } from "../vdf/merge";
import { conditionHolds } from "../vdf/merge";
import { sameKey } from "../vdf/model";
import type { Token } from "../vdf/tokens";
import { tokenize, VdfSyntaxError } from "../vdf/tokens";

export interface AnimCommand {
	/** The command and its arguments: ["Animate", "Panel", "Alpha", "255", ...]. */
	args: string[];
	condition?: string;
}

export interface AnimEvent {
	commands: AnimCommand[];
	/** Platform condition on the event line, like "$WIN32". */
	condition?: string;
	name: string;
}

type StringToken = Extract<Token, { kind: "string" }>;

function readCommands(tokens: Token[], start: number): [AnimCommand[], number] {
	const commands: AnimCommand[] = [];
	let index = start;
	let current: AnimCommand | undefined;
	let line = -1;
	for (; index < tokens.length; index += 1) {
		const token = tokens[index] as Token;
		if (token.kind === "close") {
			return [commands, index + 1];
		}
		if (token.kind === "open") {
			throw new VdfSyntaxError("Unexpected { inside an event", token.line);
		}
		if (token.kind === "condition") {
			if (!current) {
				throw new VdfSyntaxError("Condition before any command", token.line);
			}
			current.condition = token.value;
			continue;
		}
		if (current && token.line === line) {
			current.args.push(token.value);
			continue;
		}
		current = { args: [token.value] };
		({ line } = token);
		commands.push(current);
	}
	throw new VdfSyntaxError(
		"Missing } after an event",
		tokens.at(-1)?.line ?? 1
	);
}

export function parseAnimations(text: string): AnimEvent[] {
	const tokens = tokenize(text);
	const events: AnimEvent[] = [];
	let index = 0;
	while (index < tokens.length) {
		const keyword = tokens[index] as Token;
		const name = tokens[index + 1];
		if (
			keyword.kind !== "string" ||
			!sameKey(keyword.value, "event") ||
			name?.kind !== "string"
		) {
			throw new VdfSyntaxError("Expected: event <name> {", keyword.line);
		}
		index += 2;
		const marker = tokens[index];
		const condition = marker?.kind === "condition" ? marker.value : undefined;
		if (condition !== undefined) {
			index += 1;
		}
		if (tokens[index]?.kind !== "open") {
			throw new VdfSyntaxError(`Event ${name.value} has no {`, name.line);
		}
		const [commands, next] = readCommands(tokens, index + 1);
		const event: AnimEvent = { commands, name: (name as StringToken).value };
		events.push(condition === undefined ? event : { ...event, condition });
		index = next;
	}
	return events;
}

const BARE = /^[^\s"{}[\]]+$/u;

function formatArg(arg: string): string {
	if (arg.includes('"')) {
		throw new Error(`Animation argument cannot hold a quote: ${arg}`);
	}
	return BARE.test(arg) ? arg : `"${arg}"`;
}

export function writeAnimations(events: readonly AnimEvent[]): string {
	const out: string[] = [];
	for (const event of events) {
		const condition = event.condition ? ` [${event.condition}]` : "";
		out.push(`event ${formatArg(event.name)}${condition}`, "{");
		for (const command of event.commands) {
			const suffix = command.condition ? ` [${command.condition}]` : "";
			out.push(`\t${command.args.map(formatArg).join("\t")}${suffix}`);
		}
		out.push("}", "");
	}
	return out.join("\r\n");
}

/**
 * The definition the game uses: the first one, across files read in manifest
 * order, whose condition holds on this platform.
 */
export function findEvent(
	files: readonly AnimEvent[][],
	name: string,
	platform: Platform = "windows"
): AnimEvent | undefined {
	for (const events of files) {
		const found = events.find(
			(event) =>
				sameKey(event.name, name) &&
				(!event.condition || conditionHolds(event.condition, platform))
		);
		if (found) {
			return found;
		}
	}
}
