// Browser mock of a live chat: `window.sayInGlobal(text)` is kiwi.mock typing
// in Global on a game server, shown at once as the stream would.
// `window.deleteInGlobal(text)` deletes a line while live updates are away, and
// `window.chatIsBack()` is their return with nothing replayed. After
// `window.chatIsLive(misses)` there is no polling either, and the first
// `misses` reads get no answer.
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
const returns = new Set<(live: boolean) => void>();
let misses = 0;

/** Tells of each line until the returned function is called. */
export const onMockLine = (run: (line: Line) => void) => addTo(listeners, run);

/** Tells of each return until the returned function is called. */
export const onMockResync = (run: (live: boolean) => void) =>
	addTo(returns, run);

/** Whether this read gets no answer. */
export function isReadMissed(): boolean {
	if (misses === 0) {
		return false;
	}
	misses -= 1;
	return true;
}

function comeBack(live: boolean) {
	for (const run of returns) {
		run(live);
	}
}

/** `write` keeps the line and returns it as titan.tf sends it. */
export function mockLines(
	write: (text: string) => Line,
	remove: (text: string) => void
) {
	if (typeof window === "undefined") {
		return;
	}
	Object.assign(window, {
		chatIsBack: () => comeBack(false),
		chatIsLive: (missed: number) => {
			misses = missed;
			comeBack(true);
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
