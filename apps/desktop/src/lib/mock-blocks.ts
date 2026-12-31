// Browser mock of blocked players in Chat: titan.tf leaves their lines out, and
// the stream says who is blocked after each change. `chat-blocked` starts with
// rivet.mock blocked; `window.blockPlayers(steamIds)` is a change on titan.tf.
import type { ChatMessage, ChatStreamEvents } from "@hype/contracts/chat";

import { withoutPlayers } from "./chat";

type Blocks = ChatStreamEvents["blocks"];

const listeners = new Set<(blocks: Blocks) => void>();

/** Tells of each change until the returned function is called. */
export function onMockBlocks(run: (blocks: Blocks) => void): () => void {
	listeners.add(run);
	return () => {
		listeners.delete(run);
	};
}

/** What titan.tf sends of a list of lines. */
export function mockBlocks(players: { steamId: string }[]) {
	let hidden = new Set(players.map((player) => player.steamId));
	if (typeof window !== "undefined") {
		Object.assign(window, {
			blockPlayers: (steamIds: string[]) => {
				hidden = new Set(steamIds);
				for (const run of listeners) {
					run({ hidden: steamIds });
				}
			},
		});
	}
	return (items: ChatMessage[]) => withoutPlayers(items, hidden);
}
