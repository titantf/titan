/**
 * Incremental Server-Sent Events parser for clients that read the stream as
 * text themselves (native over XMLHttpRequest, desktop over a Tauri
 * channel) instead of through the browser's EventSource.
 *
 * Follows the WHATWG event stream rules: lines end in CRLF, LF or CR (also
 * split across chunks), a leading byte order mark is dropped, `:` lines are
 * comments (heartbeats), a blank line dispatches the event, `id:` becomes the
 * last event id when the event is dispatched, `retry:` sets the reconnection
 * time. Import-free, so it can sit in every client bundle.
 */

/** One dispatched event. */
export interface SseEvent {
	data: string;
	/** `event:` field, `message` when the event had none. */
	event: string;
	/** Last event id when the event was dispatched (`""` when none yet). */
	id: string;
}

export interface SseParser {
	/** Feed the next piece of the stream; returns the events it completed. */
	feed: (text: string) => SseEvent[];
	/** Last event id of the stream so far (what `Last-Event-ID` resumes from). */
	readonly lastEventId: string;
	/** Reconnection time the server asked for with `retry:`, if any. */
	readonly retryMs: number | null;
}

const DIGITS = /^\d+$/u;
const BOM = 0xfe_ff;

/** A parser for one connection; `lastEventId` carries the cursor over from the previous one. */
export function createSseParser(lastEventId = ""): SseParser {
	let pending = "";
	let started = false;
	/** The previous piece ended in CR: a LF at the start of the next belongs to it. */
	let skipLf = false;
	let data = "";
	let eventType = "";
	let idBuffer = lastEventId;
	let dispatchedId = lastEventId;
	let retryMs: number | null = null;

	const dispatch = (out: SseEvent[]) => {
		dispatchedId = idBuffer;
		if (data === "") {
			eventType = "";
			return;
		}
		out.push({
			data: data.endsWith("\n") ? data.slice(0, -1) : data,
			event: eventType || "message",
			id: dispatchedId,
		});
		data = "";
		eventType = "";
	};

	const field = (name: string, value: string) => {
		if (name === "event") {
			eventType = value;
		} else if (name === "data") {
			data += `${value}\n`;
		} else if (name === "id") {
			if (!value.includes("\0")) {
				idBuffer = value;
			}
		} else if (name === "retry" && DIGITS.test(value)) {
			retryMs = Number(value);
		}
	};

	const line = (text: string, out: SseEvent[]) => {
		if (text === "") {
			dispatch(out);
			return;
		}
		if (text.startsWith(":")) {
			return;
		}
		const colon = text.indexOf(":");
		if (colon === -1) {
			field(text, "");
			return;
		}
		const value = text.slice(colon + 1);
		field(text.slice(0, colon), value.startsWith(" ") ? value.slice(1) : value);
	};

	/** The stream's first chunk loses its byte order mark. */
	const withoutBom = (text: string): string => {
		if (started) {
			return text;
		}
		started = true;
		return text.charCodeAt(0) === BOM ? text.slice(1) : text;
	};

	/**
	 * The last index of a line that ends with the CR at `i`: a LF right after
	 * it belongs to it, and a CR that ends the chunk waits for the next one.
	 */
	const crLineEnd = (text: string, i: number): number => {
		if (i + 1 === text.length) {
			skipLf = true;
			return i;
		}
		return text[i + 1] === "\n" ? i + 1 : i;
	};

	return {
		feed(input: string): SseEvent[] {
			const out: SseEvent[] = [];
			if (input === "") {
				return out;
			}
			const text = withoutBom(input);
			let start = skipLf && text.startsWith("\n") ? 1 : 0;
			skipLf = false;
			for (let i = start; i < text.length; i += 1) {
				const c = text[i];
				if (c !== "\r" && c !== "\n") {
					continue;
				}
				line(pending + text.slice(start, i), out);
				pending = "";
				if (c === "\r") {
					i = crLineEnd(text, i);
				}
				start = i + 1;
			}
			pending += text.slice(start);
			return out;
		},
		get lastEventId() {
			return dispatchedId;
		},
		get retryMs() {
			return retryMs;
		},
	};
}
