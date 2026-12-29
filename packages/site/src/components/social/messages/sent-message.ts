// A message the viewer just sent, in the open conversation. Private messages,
// guild chats and groups all use it (./message-queries.ts).
import type {
	InfiniteData,
	QueryClient,
	QueryKey,
} from "@tanstack/react-query";

export type Emotes = Record<string, string>;

/** A page of any conversation, newest message first. */
export interface MessagePage<Message> {
	emotes: Emotes;
	items: Message[];
}

/** Puts a sent message at the end of the open conversation. */
function withMessage<
	Message extends { id: string },
	Page extends MessagePage<Message>,
>(
	data: InfiniteData<Page, number | undefined> | undefined,
	sent: Message & { emotes: Emotes }
): InfiniteData<Page, number | undefined> | undefined {
	const [newest, ...older] = data?.pages ?? [];
	// The live refresh can be faster than the answer to the send.
	if (!(data && newest) || newest.items.some(({ id }) => id === sent.id)) {
		return data;
	}
	const items: Message[] = [sent, ...newest.items];
	return {
		...data,
		pages: [
			{ ...newest, emotes: { ...newest.emotes, ...sent.emotes }, items },
			...older,
		],
	};
}

/** Shows a sent message at once, then reads the list and the conversation again. */
export async function showSent<
	Message extends { id: string },
	Page extends MessagePage<Message>,
>(
	queryClient: QueryClient,
	{ listKey, queryKey }: { listKey: QueryKey; queryKey: QueryKey },
	sent: Message & { emotes: Emotes }
): Promise<void> {
	// A refresh that is under way was asked for before this message.
	await queryClient.cancelQueries({ queryKey });
	queryClient.setQueryData<InfiniteData<Page, number | undefined>>(
		queryKey,
		(data) => withMessage<Message, Page>(data, sent)
	);
	queryClient.invalidateQueries({ queryKey: listKey });
	// The refresh stopped above may have carried somebody else's message. Where
	// the list's key covers the conversation, it is being read already.
	queryClient.invalidateQueries({ queryKey }, { cancelRefetch: false });
}
