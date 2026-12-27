import { byteLength } from "@hype/contracts/name-tags";

import { STYLED_LINE_BYTES } from "../../chat/mention-draw";
import { cutBytes, messageLine } from "./private-messages/text";

/** Bytes a line keeps for its colour codes and the divider after the name. */
const LOOK_BYTES = 40;

/**
 * What somebody wrote, as the game prints it after `name`: a line break is a
 * space and braces are parentheses, so every word stays. A text with more
 * bytes than the game can hold ends in "…".
 */
export function writtenText(text: string, name: string): string {
	const line = messageLine(text);
	const room = STYLED_LINE_BYTES - LOOK_BYTES - byteLength(name);
	return byteLength(line) <= room
		? line
		: `${cutBytes(line, room - byteLength("…"))}…`;
}
