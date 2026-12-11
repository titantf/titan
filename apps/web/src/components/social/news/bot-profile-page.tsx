"use client";

import { QueryView } from "@/components/site/query-state";
import { useMe } from "@/hooks/use-me";

import { PostCard } from "../post-card";
import { BotProfileView } from "./bot-profile-view";
import { SAMPLE_BOT_PROFILE } from "./bot-samples";
import { useBotProfile, useMuteBot } from "./news-data";
import type { BotProfile } from "./types";

/** A bot's profile page body: loads the profile, wires Mute. */
export function BotProfilePage({
	slug,
	initial,
}: {
	slug: string;
	initial?: BotProfile;
}) {
	const me = useMe();
	const profile = useBotProfile(slug, initial);
	const mute = useMuteBot();
	return (
		<QueryView
			data={profile.data}
			error={profile.data ? null : profile.error}
			errorTitle="Couldn't load this bot"
			label="Loading this bot"
			loading={profile.isPending}
			onRetry={() => profile.refetch()}
			sample={SAMPLE_BOT_PROFILE}
		>
			{(shown) => (
				<BotProfileView
					mutePending={mute.isPending}
					onMuteChange={(muted) => mute.mutate({ bot: shown.bot, muted })}
					profile={shown}
					renderPost={(post) => <PostCard key={post.id} post={post} />}
					signedIn={Boolean(me.data)}
				/>
			)}
		</QueryView>
	);
}
