import type { ChannelList, ChatChannel } from "@hype/contracts/chat";
import { GLOBAL_CHANNEL } from "@hype/contracts/chat-limits";

/** Global before the channel list has loaded (it is always joinable). */
export const GLOBAL: ChatChannel = {
	connecting: 0,
	countryId: "",
	flagId: "",
	id: GLOBAL_CHANNEL,
	joinable: true,
	kind: "global",
	last: null,
	map: "",
	name: "Global",
	online: true,
	players: 0,
	slots: 0,
};

/**
 * The open channel with fresh status from the list (players, map), or the
 * one picked if the list does not have it (yet). `loading` while a linked
 * channel waits for the list; an unknown or offline id resolves to none.
 */
export function resolveChannel(
	id: string | null,
	picked: ChatChannel | null,
	list: ChannelList | undefined
): { channel: ChatChannel | null; loading: boolean } {
	if (!id) {
		return { channel: null, loading: false };
	}
	const listed = list?.channels.find((c) => c.id === id && c.joinable);
	if (listed) {
		return { channel: listed, loading: false };
	}
	if (picked?.id === id) {
		return { channel: picked, loading: false };
	}
	if (id === GLOBAL_CHANNEL) {
		return { channel: GLOBAL, loading: false };
	}
	return { channel: null, loading: list === undefined };
}
