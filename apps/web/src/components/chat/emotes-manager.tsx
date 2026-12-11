"use client";

import type { EmoteItem, EmotesResponse } from "@hype/contracts/chat";
import { EMOTE_SORT_OPTIONS } from "@hype/contracts/chat-lists";
import { pickOption } from "@hype/contracts/list-options";
import { filterByWords, searchWords } from "@hype/contracts/search-words";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { StarIcon } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { ListSort, ListToolbar } from "@/components/site/list-controls";
import { ListSearch } from "@/components/site/list-search";
import { NoMatches, SearchSummary } from "@/components/site/list-search-states";
import { ApiError, api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { Section } from "./emote-cells";
import { orderEmotes } from "./emote-order";
import { EMOTES_QUERY_KEY } from "./emote-picker";
import {
	AllEmotesSection,
	FavouritesTable,
	MyEmotesTable,
} from "./emote-tables";
import { NewEmoteForm } from "./new-emote-form";

/** What an emote search reads: name, description and submitter. */
const emoteText = (e: EmoteItem) =>
	`${e.name} ${e.description} ${e.creator.name}`;

/** Emote gallery (legacy emotes.php); `?q=` filters every section. */
export function EmotesManager({
	initial,
	signedIn,
}: {
	initial: EmotesResponse;
	signedIn: boolean;
}) {
	const queryClient = useQueryClient();
	const params = useSearchParams();
	const q = params.get("q") ?? "";
	const sort = pickOption(params.get("sort"), EMOTE_SORT_OPTIONS, "popular");
	const words = searchWords(q);
	const searching = words.length > 0;
	const { data } = useQuery({
		initialData: initial,
		queryFn: () => api.get<EmotesResponse>("/api/chat/emotes"),
		queryKey: EMOTES_QUERY_KEY,
	});
	const invalidate = () =>
		queryClient.invalidateQueries({ queryKey: EMOTES_QUERY_KEY });

	const favourite = useMutation({
		mutationFn: ({ id, on }: { id: string; on: boolean }) =>
			on
				? api.post(`/api/chat/emotes/${id}/favourite`)
				: api.delete(`/api/chat/emotes/${id}/favourite`),
		onError: (error) => toast.error(error.message),
		onSuccess: (_d, { on }) => {
			toast.success(
				on ? "Emote added to favourites." : "Emote removed from favourites."
			);
			invalidate();
		},
	});
	const remove = useMutation({
		mutationFn: (id: string) => api.delete(`/api/chat/emotes/${id}`),
		onError: (error) => {
			toast.error(
				error instanceof ApiError && error.code === "DELETE_WINDOW_EXPIRED"
					? "Emotes can no longer be deleted 1 hour after creation."
					: error.message
			);
		},
		onSuccess: () => {
			toast.success("Emote deleted.");
			invalidate();
		},
	});

	const { quota } = data;
	const items = orderEmotes(filterByWords(data.items, q, emoteText), sort);
	const signedInQuota = signedIn ? quota : null;
	const others = signedInQuota
		? items.filter((e) => !(e.mine || e.isFavourite))
		: items;

	const star = (emote: EmoteItem) => (
		<Button
			aria-label={emote.isFavourite ? "Unfavourite" : "Favourite"}
			disabled={favourite.isPending}
			onClick={() => favourite.mutate({ id: emote.id, on: !emote.isFavourite })}
			size="icon-xs"
			variant="ghost"
		>
			<StarIcon className={cn(emote.isFavourite && "fill-current")} />
		</Button>
	);

	return (
		<div
			className={cn(
				"grid gap-6",
				signedInQuota ? "lg:grid-cols-[18rem_1fr]" : ""
			)}
		>
			{signedInQuota ? (
				<div className="lg:sticky lg:top-16 lg:self-start">
					<NewEmoteForm onCreated={invalidate} quota={signedInQuota} />
				</div>
			) : null}
			<div className="min-w-0 space-y-6">
				<div className="space-y-2">
					<ListToolbar
						search={
							<ListSearch
								label="Search emotes"
								placeholder="Search emotes by name, description or submitter"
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
						count={items.length}
						noun={["emote", "emotes"]}
						query={searching ? q : ""}
					/>
				</div>
				{searching && items.length === 0 ? (
					<NoMatches clearHref="/emotes" query={q} what="emotes" />
				) : (
					<>
						{signedInQuota ? (
							<>
								<Section
									className={cn(
										signedInQuota.used >= signedInQuota.limit &&
											"text-destructive"
									)}
									title={`My emotes (${signedInQuota.used}/${signedInQuota.limit})`}
								>
									<MyEmotesTable
										deleting={remove.isPending}
										items={items.filter((e) => e.mine)}
										onDelete={(id) => remove.mutate(id)}
										words={words}
									/>
								</Section>
								<Section title="My favourites">
									<FavouritesTable
										items={items.filter((e) => e.isFavourite)}
										star={star}
										words={words}
									/>
								</Section>
							</>
						) : null}
						<AllEmotesSection
							items={others}
							key={`${words.join(" ")}|${sort}`}
							star={signedInQuota ? star : undefined}
							words={words}
						/>
					</>
				)}
			</div>
		</div>
	);
}
