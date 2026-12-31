// The words of a reload: which server answered, and if the answer looks good.
import type {
	ReloadCommandStatus,
	ServerReloadRequest,
	ServerReloadSent,
} from "@hype/contracts/staff-server-reload";

import type { Tone } from "@/components/admin/kit/status-pill";

/** What SourceMod and the game print when a reload did not work. */
const TROUBLE_RE =
	/not loaded|fail|error|could not|couldn't|unable|unknown command|does(?:n't| not) exist|not f(?:i|ou)nd/i;

export const answerLooksBad = (answer: string): boolean =>
	TROUBLE_RE.test(answer);

export interface ReloadLine {
	/** null until the server answered, "" when it printed nothing. */
	answer: string | null;
	command: string;
	id: string;
}

export interface ServerResult {
	lines: ReloadLine[];
	pill: { label: string; tone: Tone };
}

/** One reload that went out, and when. */
export interface ReloadSend {
	request: ServerReloadRequest;
	sent: ServerReloadSent;
	sentAt: number;
}

/**
 * A reload and what went to its held servers later, as one: every server once,
 * in its first place, with what was sent there last.
 */
export const mergeSent = (sends: readonly ReloadSend[]): ServerReloadSent => ({
	commands: sends[0]?.sent.commands ?? [],
	servers: [
		...new Map(
			sends
				.flatMap(({ sent }) => sent.servers)
				.map((server) => [server.id, server] as const)
		).values(),
	],
});

/** Every command id of a reload, over all its servers. */
export const reloadIds = ({ servers }: ServerReloadSent): string[] =>
	servers.flatMap(({ commandIds }) => commandIds);

/** The servers that got nothing because players are in a run there. */
export const heldServers = ({ servers }: ServerReloadSent): string[] =>
	servers.filter(({ held }) => held).map(({ id }) => id);

export const allAnswered = (
	items: readonly ReloadCommandStatus[] | undefined
): boolean => items?.every(({ answer }) => answer !== null) ?? false;

/** One server's commands with its answers, and how it went in a word. */
export function serverResult(
	commandIds: readonly string[],
	commands: readonly string[],
	items: readonly ReloadCommandStatus[],
	held = false
): ServerResult {
	if (held) {
		return { lines: [], pill: { label: "In a run, not sent", tone: "wait" } };
	}
	if (commandIds.length === 0) {
		return { lines: [], pill: { label: "Offline, not sent", tone: "neutral" } };
	}
	const byId = new Map(items.map((item) => [item.id, item]));
	const lines = commandIds.map((id, index) => ({
		answer: byId.get(id)?.answer ?? null,
		command: commands[index] ?? "",
		id,
	}));
	if (lines.some(({ answer }) => answer !== null && answerLooksBad(answer))) {
		return { lines, pill: { label: "Check the answer", tone: "bad" } };
	}
	if (lines.every(({ answer }) => answer !== null)) {
		return { lines, pill: { label: "Answered", tone: "good" } };
	}
	const taken = commandIds.some((id) => byId.get(id)?.taken);
	return {
		lines,
		pill: {
			label: taken ? "Sent, no answer yet" : "Waiting for the server",
			tone: "wait",
		},
	};
}
