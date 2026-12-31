"use client";

import type { EmotesResponse } from "@hype/contracts/chat";
import { EMOTE_SORT_OPTIONS } from "@hype/contracts/chat-lists";

import { SAMPLE_EMOTES_PAGE } from "@/components/chat/chat-samples";
import { EmotesBody } from "@/components/chat/emotes-body";
import { ListSort, ListToolbar } from "@/components/site/list-controls";
import { ListSearch } from "@/components/site/list-search";
import { PageHeader } from "@/components/site/page-header";
import { SampleSkeleton } from "@/components/site/skullet";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { useMe } from "@/hooks/use-me";

/** A visitor has no form, no emotes of their own and no favourites. */
const VISITOR_SAMPLE: EmotesResponse = { ...SAMPLE_EMOTES_PAGE, quota: null };

/**
 * The emotes page while it loads, drawn from the page's own parts: a player
 * who is signed in has the form for a new emote and two lists of their own
 * over the big one (#2405).
 */
export function EmotesSkeleton() {
	const signedIn = Boolean(useMe().data);
	return (
		<SampleSkeleton
			id={signedIn ? "emotes-player" : "emotes"}
			label="Loading the emotes"
		>
			<PageHeader
				actions={
					signedIn ? null : (
						<SteamSignInButton
							callbackURL="/emotes"
							label="Sign in to add emotes"
						/>
					)
				}
				description="Use them anywhere as :name: in chat, posts and the forum."
				title="Emotes"
			/>
			<EmotesBody
				data={signedIn ? SAMPLE_EMOTES_PAGE : VISITOR_SAMPLE}
				noMatches={null}
				q=""
				signedIn={signedIn}
				sort="popular"
				toolbar={() => (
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
							value="popular"
						/>
					</ListToolbar>
				)}
			/>
		</SampleSkeleton>
	);
}
