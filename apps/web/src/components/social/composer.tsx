"use client";

import { Button } from "@hype/ui/components/button";
import { useMutation } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { useState } from "react";
import { COMPOSER_ID } from "@/components/site/anchors";
import { useInvalidateMe, useMe } from "@/hooks/use-me";
import { useStoredValue } from "@/hooks/use-stored-value";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { toast } from "@/lib/toast";
import { AuthorAvatar } from "./author";
import { errorToast, rewardToast } from "./feedback";
import { MarkdownEditor } from "./markdown-editor";
import { rulesAgreementDue, rulesAgreementKey } from "./posting-rules-key";
import { SignInPrompt } from "./sign-in-prompt";
import type { DailyReward, FeedPost } from "./types";

export const POST_MAX_LENGTH = 5000;

/* Shown about once a week, so the rules dialog is a chunk of its own. */
const PostingRulesDialog = dynamic(
	() => import("./posting-rules").then((m) => m.PostingRulesDialog),
	{ ssr: false }
);

/**
 * Activity post composer. About once a week it shows the posting rules before
 * a post goes out: one "Agree and post" button, remembered in this browser.
 */
export function Composer({ onPosted }: { onPosted: (post: FeedPost) => void }) {
	const me = useMe();
	const invalidateMe = useInvalidateMe();
	const [content, setContent] = useState("");
	const [editorKey, setEditorKey] = useState(0);
	const [rulesOpen, setRulesOpen] = useState(false);
	const [rulesMounted, setRulesMounted] = useState(false);
	const [agreedAt, setAgreedAt] = useStoredValue(
		rulesAgreementKey(me.data?.user.id ?? "guest")
	);

	const attempt = useAttemptKey();
	const create = useMutation({
		mutationFn: () =>
			api.post<{ post: FeedPost; reward: DailyReward | null }>(
				"/api/social/posts",
				{ content },
				{ idempotencyKey: attempt.keyFor({ content }) }
			),
		onError: (error) =>
			errorToast(error, "An error occurred while adding your new post."),
		onSuccess: ({ post, reward }) => {
			attempt.reset();
			setContent("");
			setEditorKey((k) => k + 1);
			onPosted(post);
			toast.success("Posted");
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
				<SignInPrompt action="post on the activity feed" />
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
		<div
			// One seamless card: the text sits straight on the card colour with no
			// box of its own, and the toolbar fades in only while it has focus.
			className="mx-4 mt-1 mb-3 flex scroll-mt-28 gap-3 rounded-2xl bg-muted/60 p-3 md:scroll-mt-20"
			data-quiet-flat=""
			id={COMPOSER_ID}
		>
			<AuthorAvatar
				author={{
					avatar: me.data.profile?.avatar || me.data.user.image || "",
					name: me.data.user.name,
					plus: false,
				}}
				size="lg"
			/>
			<div className="min-w-0 flex-1">
				<MarkdownEditor
					actions={
						<>
							{content ? (
								<Button
									onClick={() => {
										setContent("");
										setEditorKey((k) => k + 1);
									}}
									size="sm"
									variant="ghost"
								>
									Cancel
								</Button>
							) : null}
							<Button
								className="rounded-full bg-brand px-5 font-bold text-brand-foreground hover:bg-brand/90"
								disabled={!content.trim() || create.isPending}
								onClick={submit}
							>
								Post
							</Button>
						</>
					}
					key={editorKey}
					maxLength={POST_MAX_LENGTH}
					minimal
					onChange={setContent}
					placeholder="What's happening? Mention players with @username"
					rows={1}
					value={content}
				/>
			</div>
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
		</div>
	);
}
