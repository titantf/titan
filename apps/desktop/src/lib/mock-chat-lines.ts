// Browser mock of a live chat: `window.sayInGlobal(text)` is kiwi.mock typing
// in Global on a game server, shown at once as the stream would.
// `window.deleteInGlobal(text)` deletes a line while live updates are away, and
// `window.chatIsBack()` is their return with nothing replayed.
import type { ChatStreamEvents } from "@hype/contracts/chat";

type Line = ChatStreamEvents["message"];

/** Keeps `run` in `set` until the returned function is called. */
function addTo<T>(set: Set<T>, run: T): () => void {
	set.add(run);
	return () => {
		set.delete(run);
	};
}

const listeners = new Set<(line: Line) => void>();
const returns = new Set<() => void>();

/** Tells of each line until the returned function is called. */
export const onMockLine = (run: (line: Line) => void) => addTo(listeners, run);

/** Tells of each `chatIsBack()` until the returned function is called. */
export const onMockResync = (run: () => void) => addTo(returns, run);

/** `write` keeps the line and returns it as titan.tf sends it. */
export function mockLines(
	write: (text: string) => Line,
	remove: (text: string) => void
) {
	if (typeof window === "undefined") {
		return;
	}
	Object.assign(window, {
		chatIsBack: () => {
			for (const run of returns) {
				run();
			}
		},
		deleteInGlobal: remove,
		sayInGlobal: (text: string) => {
			const line = write(text);
			for (const run of listeners) {
				run(line);
			}
		},
	});
}
