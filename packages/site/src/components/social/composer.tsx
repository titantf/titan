"use client";

import { Button } from "@hype/ui/components/button";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { useState } from "react";
import { COMPOSER_ID } from "@/components/site/anchors";
import { useInvalidateMe, useMe } from "@/hooks/use-me";
import { useStoredValue } from "@/hooks/use-stored-value";
import { api, outcomeUncertain } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { toast } from "@/lib/toast";
import {
	ComposerCard,
	PostOptionsButton,
	SEND_LOOK,
	usePostDraft,
} from "./composer-card";
import { errorToast, rewardToast } from "./feedback";
import { useViewerGuild } from "./guild-feed";
import {
	type AudienceChoice,
	DEFAULT_REPLY_SETTINGS,
	type ReplySettings,
} from "./post-options-model";
import { rulesAgreementDue, rulesAgreementKey } from "./posting-rules-key";
import { SignInPrompt } from "./sign-in-prompt";
import type { DailyReward, FeedPost } from "./types";

/** Who reads a new post: everyone, or the writer's guild (#741). */
export type PostAudience = "guild" | "guild-public" | "public";

/* Shown about once a week, so the rules dialog is a chunk of its own. */
const PostingRulesDialog = dynamic(
	() => import("./posting-rules").then((m) => m.PostingRulesDialog),
	{ ssr: false }
);

/** The player whose guestbook is written in (#1552). */
export type GuestbookTarget = NonNullable<FeedPost["guestbook"]>;

/**
 * The page's own composer is where "Post" links lead; a dialog's and a
 * guestbook's are not.
 */
const anchorOf = (initialText: string, elsewhere: boolean) =>
	initialText || elsewhere ? undefined : COMPOSER_ID;

const guestbookPath = (guestbook: GuestbookTarget) =>
	`/api/social/profiles/${guestbook.steamId}/comments`;

/**
 * Activity post composer. About once a week it shows the posting rules before
 * a post goes out: one "Agree and post" button, remembered in this browser.
 * A member of a guild may post to it instead (the guild page's endpoint).
 * Pictures upload while the player writes and go out below the text; one
 * alone is a post too. `initialText` is what a "Share to feed" starts with
 * (#1429); nothing goes out before the player presses Post. The plus button's
 * dialog (#1552) follows the draft with `onText`. With `guestbook` the post
 * goes into that player's guestbook, for everyone to read.
 */
export function Composer({
	autoFocus,
	className,
	guestbook,
	inDialog = false,
	initialText = "",
	onCancel,
	onPosted,
	onText,
}: {
	autoFocus?: boolean;
	className?: string;
	guestbook?: GuestbookTarget | null;
	/** Opened over a page, which may have its own composer. */
	inDialog?: boolean;
	initialText?: string;
	/** The player dropped the draft. */
	onCancel?: () => void;
	onPosted: (post: FeedPost) => void;
	/** Each change of the draft's text. */
	onText?: (text: string) => void;
}) {
	const me = useMe();
	const invalidateMe = useInvalidateMe();
	const draft = usePostDraft({ text: initialText });
	const { content, linkCard, pictures, text } = draft;
	const [rulesOpen, setRulesOpen] = useState(false);
	const [rulesMounted, setRulesMounted] = useState(false);
	const [agreedAt, setAgreedAt] = useStoredValue(
		rulesAgreementKey(me.data?.user.id ?? "guest")
	);

	const queryClient = useQueryClient();
	const viewerGuild = useViewerGuild();
	// A guestbook post is not a guild's: no choice of readers.
	const guild = guestbook ? null : viewerGuild;
	const [picked, setAudience] = useState<PostAudience>("public");
	// Left the guild meanwhile: back to everyone.
	const audience = guild ? picked : "public";
	const publicPath = guestbook ? guestbookPath(guestbook) : "/api/social/posts";
	const path =
		guild && audience !== "public"
			? `/api/guilds/${encodeURIComponent(guild.tag)}/posts`
			: publicPath;
	// Who can reply and quote, and approval (#788): sent only when changed.
	const [settings, setSettings] = useState<ReplySettings>(
		DEFAULT_REPLY_SETTINGS
	);
	const [optionsOpen, setOptionsOpen] = useState(false);
	const replyOptions = {
		...(settings.approveReplies ? { approveReplies: true } : {}),
		...(settings.replyAudience === "anyone"
			? {}
			: { replyAudience: settings.replyAudience }),
	};
	const body =
		audience === "public"
			? { content, ...replyOptions, ...linkCard.choice }
			: {
					content,
					guildOnly: audience === "guild",
					...replyOptions,
					...linkCard.choice,
				};
	const audienceChoice: AudienceChoice<PostAudience> | null = guild
		? {
				onChange: setAudience,
				options: [
					{ label: "Everyone", value: "public" },
					{ label: `${guild.name} members`, value: "guild" },
					{ label: `${guild.name} page, public`, value: "guild-public" },
				],
				value: audience,
			}
		: null;

	const attempt = useAttemptKey();
	const create = useMutation({
		mutationFn: () =>
			api.post<{ post: FeedPost; reward: DailyReward | null }>(path, body, {
				idempotencyKey: attempt.keyFor({
					audience,
					content,
					guestbook: guestbook?.steamId,
					...replyOptions,
					...linkCard.choice,
				}),
			}),
		onError: (error, _input, sent) => {
			pictures.store.failed(sent ?? [], outcomeUncertain(error));
			errorToast(error, "An error occurred while adding your new post.");
		},
		onMutate: () => pictures.store.send(),
		onSuccess: ({ post, reward }, _input, sent) => {
			attempt.reset();
			pictures.store.posted(sent);
			draft.empty();
			setSettings(DEFAULT_REPLY_SETTINGS);
			onPosted(post);
			toast.success("Posted");
			if (guild && audience !== "public") {
				queryClient.invalidateQueries({
					queryKey: ["guilds", guild.tag, "posts"],
				});
			}
			if (guestbook) {
				queryClient.invalidateQueries({
					queryKey: ["social", "wall", guestbook.steamId],
				});
			}
			rewardToast(reward);
			if (reward) {
				invalidateMe();
			}
		},
	});

	if (me.isPending) {
		return null;
	}
	if (!me.data) {
		return (
			<div className="px-4 py-3">
				<SignInPrompt action="post" />
			</div>
		);
	}

	const submit = () => {
		if (rulesAgreementDue(agreedAt, Date.now())) {
			setRulesMounted(true);
			setRulesOpen(true);
		} else {
			create.mutate();
		}
	};

	return (
		<ComposerCard
			actions={
				<>
					<PostOptionsButton
						audience={audienceChoice}
						onChange={setSettings}
						onOpenChange={setOptionsOpen}
						value={settings}
					/>
					{(text || pictures.has) && !create.isPending ? (
						<Button
							onClick={() => {
								pictures.store.clear();
								draft.empty();
								onCancel?.();
							}}
							size="sm"
							variant="ghost"
						>
							Cancel
						</Button>
					) : null}
					<Button
						className={SEND_LOOK}
						disabled={!(content && pictures.ready) || create.isPending}
						onClick={submit}
					>
						Post
					</Button>
				</>
			}
			autoFocus={autoFocus}
			className={className}
			draft={draft}
			id={anchorOf(initialText, inDialog || Boolean(guestbook))}
			keepOpen={optionsOpen}
			locked={create.isPending}
			onText={onText}
			placeholder={
				guestbook ? `Write in ${guestbook.name}'s guestbook` : undefined
			}
		>
			{rulesMounted ? (
				<PostingRulesDialog
					onAccept={() => {
						setAgreedAt(String(Date.now()));
						create.mutate();
					}}
					onOpenChange={setRulesOpen}
					open={rulesOpen}
					pending={create.isPending}
				/>
			) : null}
		</ComposerCard>
	);
}
