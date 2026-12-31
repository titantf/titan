"use client";

import type { EmotesResponse } from "@hype/contracts/chat";
import { EMOTE_SORT_OPTIONS } from "@hype/contracts/chat-lists";
import { pickOption } from "@hype/contracts/list-options";
import { searchWords } from "@hype/contracts/search-words";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { EMOTES_QUERY_KEY } from "@/components/chat/emote-picker";
import { EmotesBody } from "@/components/chat/emotes-body";
import { ListSort, ListToolbar } from "@/components/site/list-controls";
import { ListSearch } from "@/components/site/list-search";
import { NoMatches, SearchSummary } from "@/components/site/list-search-states";
import { api } from "@/lib/api-client";

/** Emote gallery (legacy emotes.php); `?q=` filters every section. */
export function EmotesManager({
	initial,
	signedIn,
}: {
	initial: EmotesResponse;
	signedIn: boolean;
}) {
	const params = useSearchParams();
	const q = params.get("q") ?? "";
	const sort = pickOption(params.get("sort"), EMOTE_SORT_OPTIONS, "popular");
	const { data } = useQuery({
		initialData: initial,
		queryFn: () => api.get<EmotesResponse>("/api/chat/emotes"),
		queryKey: EMOTES_QUERY_KEY,
	});
	return (
		<EmotesBody
			data={data}
			noMatches={<NoMatches clearHref="/emotes" query={q} what="emotes" />}
			q={q}
			signedIn={signedIn}
			sort={sort}
			toolbar={(count) => (
				<>
					<ListToolbar
						search={
							<ListSearch
								label="Search emotes"
								placeholder="Name, description or submitter"
							/>
						}
					>
						<ListSort
							defaultValue="popular"
							options={EMOTE_SORT_OPTIONS}
							value={sort}
						/>
					</ListToolbar>
					<SearchSummary
						clearHref="/emotes"
						count={count}
						noun={["emote", "emotes"]}
						query={searchWords(q).length > 0 ? q : ""}
					/>
				</>
			)}
		/>
	);
}
