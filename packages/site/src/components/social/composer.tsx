"use client";

import type { PostAudience } from "@hype/contracts/social-limits";
import { Button } from "@hype/ui/components/button";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { BookOpenIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { type ReactNode, useEffect, useLayoutEffect, useState } from "react";
import { COMPOSER_ID } from "@/components/site/anchors";
import { useInvalidateMe, useMe } from "@/hooks/use-me";
import { useStoredValue } from "@/hooks/use-stored-value";
import { api, outcomeUncertain } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import {
	type DraftSession,
	type DraftWords,
	NO_WORDS,
} from "@/lib/post-draft-session";
import { toast } from "@/lib/toast";
import {
	ComposerCard,
	PostOptionsButton,
	SEND_LOOK,
	usePostDraft,
} from "./composer-card";
import {
	type ComposerPoll,
	PollButton,
	useComposerPoll,
} from "./composer-poll";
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
import { useDraftWords } from "./use-box-draft";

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

const placeholderOf = (
	guestbook: GuestbookTarget | null | undefined,
	quoting: boolean
) => {
	if (quoting) {
		return "Say something about this post";
	}
	return guestbook ? `Write in ${guestbook.name}'s guestbook` : undefined;
};

const guestbookPath = (guestbook: GuestbookTarget) =>
	`/api/social/profiles/${guestbook.steamId}/comments`;

/** The reply settings a post is sent with: only the changed ones (#788). */
const changedOptions = (settings: ReplySettings) => ({
	...(settings.allowReactions ? { allowReactions: true } : {}),
	...(settings.approveReplies ? { approveReplies: true } : {}),
	...(settings.replyAudience === "anyone"
		? {}
		: { replyAudience: settings.replyAudience }),
});

/** With a poll and no words Post can be pressed too: it says what is missing. */
const started = (content: string, poll: ComposerPoll) =>
	Boolean(content) || poll.open;

/** What the post still needs before it can go out; null: nothing. */
const missingOf = (content: string, poll: ComposerPoll) =>
	poll.problem ?? (content ? null : "Write a few words to go with your poll.");

/** Whose guestbook the window writes in, over the text (#1552). */
function InGuestbook({ of }: { of?: GuestbookTarget | null }) {
	return of ? (
		<p className="flex min-w-0 items-center gap-1.5 pt-0.5 font-semibold text-muted-foreground text-sm">
			<BookOpenIcon aria-hidden="true" className="size-4 shrink-0" />
			<span className="truncate">{of.name}'s guestbook</span>
		</p>
	) : null;
}

/** The words and options: the draft's (#240), else this composer's own. */
function useWords(session: DraftSession | undefined, initialText: string) {
	const [own, setOwn] = useState<DraftWords>({
		...NO_WORDS,
		text: initialText,
	});
	const kept = useDraftWords(session);
	// What a quick player wrote before the draft was there goes into it (#5263).
	const [early, setEarly] = useState(!session);
	useLayoutEffect(() => {
		if (!(session && early)) {
			return;
		}
		setEarly(false);
		if (session.state().empty) {
			session.edit(own);
		} else if (own.text) {
			session.edit({ text: `${session.words().text}\n\n${own.text}` });
		}
	}, [session, early, own]);
	const edit = (part: Partial<DraftWords>) =>
		session ? session.edit(part) : setOwn((words) => ({ ...words, ...part }));
	return { edit, words: session && !early ? kept : own };
}

/** The draft remembers whose link's card the writer closed. */
function useKeptCard(
	session: DraftSession | undefined,
	cardOff: string | null
) {
	useEffect(() => {
		if (session && session.words().cardOff !== cardOff) {
			session.edit({ cardOff });
		}
	}, [session, cardOff]);
}

/**
 * A draft for the writer's guild never goes out to everyone by itself: not
 * while the guild is still loading, and not once they left it.
 */
function guildMissing(guild: unknown, onLeft: () => void) {
	if (guild === undefined) {
		toast.error("Couldn't check your guild yet. Try again in a moment.");
	} else {
		onLeft();
		toast.info(
			"You are no longer in a guild, so everyone will read this. Press Post again to send it."
		);
	}
}

/**
 * Activity post composer. About once a week it shows the posting rules before
 * a post goes out: one "Agree and post" button, remembered in this browser.
 * A member of a guild may post to it instead (the guild page's endpoint).
 * Pictures upload while the player writes and go out below the text; one
 * alone is a post too. `initialText` is what a "Share to feed" starts with
 * (#1429); nothing goes out before the player presses Post. With `session` it
 * goes on with that draft (#240). As a `stage` it is the whole of the plus
 * button's window (#1552, new-post-dialog.tsx). With `guestbook` the post goes
 * into that player's guestbook, for everyone to read. With `quote` it quotes
 * that post, whose card stands under the text (#789).
 */
export function Composer({
	autoFocus,
	className,
	footer,
	guestbook,
	initialText = "",
	onCancel,
	onPosted,
	onRefused,
	onWriting,
	quote,
	session,
	stage = false,
}: {
	autoFocus?: boolean;
	className?: string;
	/** Under the text of the card; `locked` while the post is on its way. */
	footer?: (locked: boolean) => ReactNode;
	guestbook?: GuestbookTarget | null;
	initialText?: string;
	/** The player dropped the draft. */
	onCancel?: () => void;
	onPosted: (post: FeedPost) => void;
	/** The post did not go out. */
	onRefused?: () => void;
	/** Told what closing would cost: it is on its way, or something is written. */
	onWriting?: (writing: { busy: boolean; dirty: boolean }) => void;
	/** The post this one quotes, and its card. */
	quote?: { card: ReactNode; postId: string };
	/** The draft it writes in: its words, pictures and options. */
	session?: DraftSession;
	stage?: boolean;
}) {
	const me = useMe();
	const invalidateMe = useInvalidateMe();
	const { edit, words } = useWords(session, initialText);
	const draft = usePostDraft(
		{ cardOff: words.cardOff, store: session?.pictures, text: words.text },
		(next) => edit({ text: next })
	);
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
	const picked = words.audience;
	const setAudience = (next: PostAudience) => edit({ audience: next });
	// Left the guild meanwhile: back to everyone.
	const audience = guild ? picked : "public";
	const publicPath = guestbook ? guestbookPath(guestbook) : "/api/social/posts";
	const path =
		guild && audience !== "public"
			? `/api/guilds/${encodeURIComponent(guild.tag)}/posts`
			: publicPath;
	// Who can reply and quote, and approval (#788): sent only when changed.
	const settings: ReplySettings = {
		allowReactions: words.allowReactions,
		approveReplies: words.approveReplies,
		replyAudience: words.replyAudience,
	};
	const setSettings = (next: ReplySettings) => edit(next);
	useKeptCard(session, linkCard.removed);
	const [optionsOpen, setOptionsOpen] = useState(false);
	const poll = useComposerPoll({ edit, off: Boolean(guestbook), words });
	const replyOptions = changedOptions(settings);
	const body = {
		content,
		...(audience === "public" ? {} : { guildOnly: audience === "guild" }),
		...replyOptions,
		...linkCard.choice,
		// These two are left out of what is sent without a poll or a quote.
		poll: poll.body,
		quotedPostId: quote?.postId,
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
					poll: poll.body,
					quote: quote?.postId,
					...replyOptions,
					...linkCard.choice,
				}),
			}),
		onError: (error, _input, sent) => {
			pictures.store.failed(sent ?? [], outcomeUncertain(error));
			session?.sending(false);
			onRefused?.();
			errorToast(error, "An error occurred while adding your new post.");
		},
		onMutate: () => {
			session?.sending(true);
			return pictures.store.send();
		},
		onSuccess: ({ post, reward }, _input, sent) => {
			attempt.reset();
			// The draft goes first: emptying the box is no change of it.
			session?.posted().catch(() => undefined);
			pictures.store.posted(sent);
			draft.empty();
			poll.empty();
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

	const busy = create.isPending;
	const dirty = Boolean(text) || pictures.has || poll.open;
	useEffect(() => {
		onWriting?.({ busy, dirty });
	}, [busy, dirty, onWriting]);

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
		const missing = missingOf(content, poll);
		if (missing) {
			toast.error(missing);
		} else if (picked !== "public" && !guestbook && !guild) {
			guildMissing(viewerGuild, () => setAudience("public"));
		} else if (rulesAgreementDue(agreedAt, Date.now())) {
			setRulesMounted(true);
			setRulesOpen(true);
		} else {
			create.mutate();
		}
	};

	const options = (
		<>
			<PostOptionsButton
				audience={audienceChoice}
				inText={stage}
				onChange={setSettings}
				onOpenChange={setOptionsOpen}
				value={settings}
			/>
			<PollButton inText={stage} locked={create.isPending} poll={poll} />
		</>
	);

	const send = (
		<Button
			busy={create.isPending}
			className={SEND_LOOK}
			disabled={!(started(content, poll) && pictures.ready)}
			onClick={submit}
		>
			Post
		</Button>
	);
	const cancel =
		(text || pictures.has || poll.open) && !create.isPending ? (
			<Button
				onClick={() => {
					pictures.store.clear();
					draft.empty();
					poll.empty();
					onCancel?.();
				}}
				size="sm"
				variant="ghost"
			>
				Cancel
			</Button>
		) : null;

	return (
		<ComposerCard
			// A window has its cross instead of Cancel.
			actions={
				stage ? (
					send
				) : (
					<>
						{options}
						{cancel}
						{send}
					</>
				)
			}
			autoFocus={autoFocus}
			className={className}
			draft={draft}
			footer={footer?.(create.isPending)}
			id={anchorOf(initialText, stage || Boolean(guestbook || quote))}
			keepOpen={optionsOpen}
			locked={create.isPending}
			placeholder={placeholderOf(guestbook, Boolean(quote))}
			quoted={quote?.card}
			stage={
				stage ? { above: <InGuestbook of={guestbook} />, options } : undefined
			}
			under={poll.fields}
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
