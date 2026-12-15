// How a channel is shown is shared with the launcher (@hype/contracts/chat-view).
export {
	type ChannelMark,
	type ChannelState,
	channelMark,
	channelName,
	channelState,
	channelStub,
	channelSubline,
	countryCode,
	mapMode,
	slotsLabel,
	slotsText,
} from "@hype/contracts/chat-view";

/** The chat page, opened on `channelId` when given (`/chat?channel=`). */
export const chatHref = (channelId?: string | null): string =>
	channelId ? `/chat?channel=${encodeURIComponent(channelId)}` : "/chat";
