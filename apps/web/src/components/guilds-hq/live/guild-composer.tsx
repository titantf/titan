"use client";

import type { PostGuild } from "@hype/contracts/guild-social";
import { Button } from "@hype/ui/components/button";
import { useMutation } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import { AuthorAvatar } from "@/components/social/author";
import { POST_MAX_LENGTH } from "@/components/social/composer-card";
import { errorToast, rewardToast } from "@/components/social/feedback";
import { useDraftLinkCard } from "@/components/social/link-card";
import { MarkdownEditor } from "@/components/social/markdown-editor";
import type { PostOptionsButton as PostOptionsButtonType } from "@/components/social/post-options";
import {
	DEFAULT_REPLY_SETTINGS,
	type ReplySettings,
} from "@/components/social/post-options-model";
import {
	rulesAgreementDue,
	rulesAgreementKey,
} from "@/components/social/posting-rules-key";
import type { DailyReward, FeedPost } from "@/components/social/types";
import { useInvalidateMe, useMe } from "@/hooks/use-me";
import { useStoredValue } from "@/hooks/use-stored-value";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { sendWithPictures } from "@/lib/picture-hold";
import { toast } from "@/lib/toast";

/** A feed post as the guild page reads it. */
export type GuildFeedPost = FeedPost & {
	canPin: boolean;
	canRemove: boolean;
	guild: PostGuild | null;
};

/* Shown about once a week, so the rules dialog is a chunk of its own. */
const PostingRulesDialog = dynamic(
	() =>
		import("@/components/social/posting-rules").then(
			(m) => m.PostingRulesDialog
		),
	{ ssr: false }
);

/* Post options (#788) load once the composer has the focus. */
const PostOptionsButton = dynamic(
	() =>
		import("@/components/social/post-options").then((m) => m.PostOptionsButton),
	{ ssr: false }
) as typeof PostOptionsButtonType;

type Audience = "everyone" | "guild";

const AUDIENCE_OPTIONS = [
	{ label: "Guild members", value: "guild" },
	{ label: "Everyone", value: "everyone" },
] as const;

/** Write on the guild's page: the feed's editor and rules, and who may read it. */
export function GuildComposer({
	onPosted,
	path,
}: {
	onPosted: (post: GuildFeedPost) => void;
	/** The guild's posts endpoint. */
	path: string;
}) {
	const me = useMe();
	const invalidateMe = useInvalidateMe();
	const [content, setContent] = useState("");
	const [audience, setAudience] = useState<Audience>("guild");
	const [editorKey, setEditorKey] = useState(0);
	const [rulesOpen, setRulesOpen] = useState(false);
	const [rulesMounted, setRulesMounted] = useState(false);
	const [agreedAt, setAgreedAt] = useStoredValue(
		rulesAgreementKey(me.data?.user.id ?? "guest")
	);
	const attempt = useAttemptKey();
	const box = useRef<HTMLDivElement>(null);
	// Who can reply and quote, and approval (#788): sent only when changed.
	const [settings, setSettings] = useState<ReplySettings>(
		DEFAULT_REPLY_SETTINGS
	);
	const [optionsOpen, setOptionsOpen] = useState(false);
	// The card of the draft's first link (#237), which the author may remove.
	const linkCard = useDraftLinkCard(content);
	const body = {
		content,
		guildOnly: audience === "guild",
		...(settings.approveReplies ? { approveReplies: true } : {}),
		...(settings.replyAudience === "anyone"
			? {}
			: { replyAudience: settings.replyAudience }),
		...linkCard.choice,
	};
	const clear = () => {
		setContent("");
		linkCard.reset();
		setEditorKey((k) => k + 1);
	};
	const create = useMutation({
		mutationFn: () =>
			api.post<{ post: GuildFeedPost; reward: DailyReward | null }>(
				path,
				body,
				{ idempotencyKey: attempt.keyFor(body) }
			),
		onError: (error) => errorToast(error, "Could not add your post."),
		onSuccess: ({ post, reward }) => {
			attempt.reset();
			clear();
			setSettings(DEFAULT_REPLY_SETTINGS);
			onPosted(post);
			toast.success("Posted");
			rewardToast(reward);
			if (reward) {
				invalidateMe();
			}
		},
	});

	if (!me.data) {
		return null;
	}
	const publish = () => sendWithPictures(box.current, () => create.mutate());
	const submit = () => {
		if (rulesAgreementDue(agreedAt, Date.now())) {
			setRulesMounted(true);
			setRulesOpen(true);
		} else {
			publish();
		}
	};

	return (
		<div className="mx-4 mb-3 flex gap-3 rounded-2xl bg-muted/60 p-3">
			<AuthorAvatar
				author={{
					avatar: me.data.profile?.avatar || me.data.user.image || "",
					flair: me.data.flair,
					name: me.data.user.name,
					plus: false,
					steamId: me.data.user.steamId ?? undefined,
				}}
				size="lg"
			/>
			<div className="min-w-0 flex-1" data-picture-box ref={box}>
				<MarkdownEditor
					actions={
						<>
							<PostOptionsButton
								audience={{
									onChange: setAudience,
									options: AUDIENCE_OPTIONS,
									value: audience,
								}}
								onChange={setSettings}
								onOpenChange={setOptionsOpen}
								value={settings}
							/>
							{content ? (
								<Button onClick={clear} size="sm" variant="ghost">
									Cancel
								</Button>
							) : null}
							{/* The feed composer's Post button: white on the darker accent. */}
							<Button
								busy={create.isPending}
								className="rounded-full bg-[color-mix(in_oklch,var(--brand),black_40%)] px-5 font-bold text-white hover:bg-[color-mix(in_oklch,var(--brand),black_48%)]"
								disabled={!content.trim()}
								onClick={submit}
							>
								Post
							</Button>
						</>
					}
					items
					keepOpen={optionsOpen}
					key={editorKey}
					maxLength={POST_MAX_LENGTH}
					minimal
					onChange={setContent}
					pictures={linkCard.preview}
					placeholder="Write to your guild. @ to mention"
					rows={1}
					value={content}
				/>
			</div>
			{rulesMounted ? (
				<PostingRulesDialog
					onAccept={() => {
						setAgreedAt(String(Date.now()));
						publish();
					}}
					onOpenChange={setRulesOpen}
					open={rulesOpen}
					pending={create.isPending}
				/>
			) : null}
		</div>
	);
}
