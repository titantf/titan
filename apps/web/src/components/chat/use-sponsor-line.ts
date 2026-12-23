"use client";

import type { SponsorLine, SponsorSlot } from "@hype/contracts/sponsor-lines";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { api } from "@/lib/api-client";
import {
	chatSponsorValueIn,
	closeSponsorCookie,
	openSponsorLine,
} from "@/lib/chat-sponsor";
import { livePoll } from "@/lib/query-policy";

const REFRESH_MS = 5 * 60_000;

const closedValue = () => chatSponsorValueIn(document.cookie);

/**
 * The chat page's sponsor line (titantf/titan#99). It starts from the one the
 * page came with and is read again every five minutes, so a line staff take
 * down goes away. Once the slot is empty or closed it stays empty until the
 * next visit: nothing ever pops in while someone is typing.
 */
export function useSponsorLine(initial: SponsorLine | null) {
	const [closed, setClosed] = useState(false);
	const { data } = useQuery({
		enabled: initial !== null && !closed,
		initialData: { line: initial },
		queryFn: async (): Promise<SponsorSlot> => {
			const { line } = await api.get<SponsorSlot>("/api/chat/sponsor");
			return { line: openSponsorLine(line, closedValue()) };
		},
		queryKey: ["chat", "sponsor", initial?.id ?? null],
		refetchInterval: livePoll((slot) => (slot?.line ? REFRESH_MS : false)),
		refetchOnWindowFocus: false,
		staleTime: REFRESH_MS,
	});
	const line = closed ? null : data.line;
	const close = () => {
		if (line) {
			// biome-ignore lint/suspicious/noDocumentCookie: the Cookie Store API is not in every supported browser yet.
			document.cookie = closeSponsorCookie(line.id, closedValue());
		}
		setClosed(true);
	};
	return { close, line };
}
