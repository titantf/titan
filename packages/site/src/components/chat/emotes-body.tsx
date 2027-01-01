"use client";

import type { EmoteItem, EmotesResponse } from "@hype/contracts/chat";
import type { EmoteSort } from "@hype/contracts/chat-lists";
import { filterByWords, searchWords } from "@hype/contracts/search-words";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { useQueryClient } from "@tanstack/react-query";
import { StarIcon } from "lucide-react";
import type { ReactNode } from "react";
import { api } from "@/lib/api-client";
import { changeRows, instantView, useInstantSave } from "@/lib/instant-save";
import { toast } from "@/lib/toast";

import { Section } from "./emote-cells";
import { orderEmotes } from "./emote-order";
import { EMOTES_QUERY_KEY } from "./emote-picker";
import {
	AllEmotesSection,
	FavouritesTable,
	MyEmotesTable,
} from "./emote-tables";
import { WaitingEmotes } from "./emotes-waiting";
import { NewEmoteForm } from "./new-emote-form";
import { useRemoveEmote } from "./use-remove-emote";

interface Star {
	id: string;
	on: boolean;
}

/** What an emote search reads: name, description and submitter. */
const emoteText = (e: EmoteItem) =>
	`${e.name} ${e.description} ${e.creator.name}`;

/**
 * The emote gallery: the form for a new emote, the emotes that wait for
 * approval, your emotes, your favourites and every other emote. The Emotes page
 * keeps the search and the order in its address, the emotes dialog
 * (./emotes-dialog.tsx) in itself.
 */
export function EmotesBody({
	data,
	noMatches,
	q,
	signedIn,
	sort,
	toolbar,
}: {
	data: EmotesResponse;
	/** Drawn in place of the lists when the search finds nothing. */
	noMatches: ReactNode;
	/** The search; it filters every list. */
	q: string;
	signedIn: boolean;
	sort: EmoteSort;
	/** The search box and the order, told how many emotes match. */
	toolbar: (count: number) => ReactNode;
}) {
	const queryClient = useQueryClient();
	const words = searchWords(q);
	const invalidate = () =>
		queryClient.invalidateQueries({ queryKey: EMOTES_QUERY_KEY });

	const favourite = useInstantSave<Star, unknown>({
		failed: ({ on }) =>
			on
				? "The emote was not added to favourites"
				: "The emote is still a favourite",
		onSaved: (_answer, { on }) =>
			toast.success(
				on ? "Emote added to favourites." : "Emote removed from favourites."
			),
		refresh: invalidate,
		save: ({ id, on }) =>
			on
				? api.post(`/api/chat/emotes/${id}/favourite`)
				: api.delete(`/api/chat/emotes/${id}/favourite`),
		scope: ["emote-favourite"],
		views: [
			instantView<EmotesResponse, Star>({
				queryKey: EMOTES_QUERY_KEY,
				show: (emotes, { id, on }) =>
					changeRows<EmoteItem, EmotesResponse>(
						emotes,
						(emote) => emote.id === id,
						(emote) => ({ ...emote, isFavourite: on })
					),
			}),
		],
	});
	const remove = useRemoveEmote();

	const { quota } = data;
	const items = orderEmotes(filterByWords(data.items, q, emoteText), sort);
	const waiting = filterByWords(data.waiting, q, emoteText);
	const signedInQuota = signedIn ? quota : null;
	const others = signedInQuota
		? items.filter((e) => !(e.mine || e.isFavourite))
		: items;

	const star = (emote: EmoteItem) => (
		<Button
			aria-label={emote.isFavourite ? "Unfavourite" : "Favourite"}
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
				<div className="space-y-2">{toolbar(items.length)}</div>
				{words.length > 0 && items.length + waiting.length === 0 ? (
					noMatches
				) : (
					<>
						{waiting.length > 0 ? (
							<WaitingEmotes
								deleting={remove.isPending}
								items={waiting}
								onDecided={invalidate}
								onDelete={(id) => remove.mutate(id)}
								words={words}
							/>
						) : null}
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
