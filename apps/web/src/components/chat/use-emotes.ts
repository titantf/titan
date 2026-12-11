import type { EmotesResponse } from "@hype/contracts/chat";
import { useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api-client";

export const EMOTES_QUERY_KEY = ["chat", "emotes"] as const;

export function useEmotes() {
	return useQuery({
		queryFn: () => api.get<EmotesResponse>("/api/chat/emotes"),
		queryKey: EMOTES_QUERY_KEY,
		staleTime: 60_000,
	});
}
