"use client";

import { cardLinkOf } from "@hype/contracts/link-cards";
import type { PostOptionsResponse } from "@hype/contracts/social";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { useMutation } from "@tanstack/react-query";
import { type RefObject, useEffect, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { api, outcomeUncertain } from "@/lib/api-client";
import { editedContent, splitPictures } from "@/lib/picture-attachments";
import { toast } from "@/lib/toast";
import {
	ComposerCard,
	POST_MAX_LENGTH,
	PostOptionsButton,
	SEND_LOOK,
	usePostDraft,
} from "./composer-card";
import { errorToast } from "./feedback";
import { linkCardEdit, useApplyEdit, withPostOptions } from "./post-edits";
import type { AudienceChoice, ReplySettings } from "./post-options-model";
import type { FeedPost } from "./types";

/** Whether the dialog may close: not while it saves, and not without asking. */
interface Guard {
	busy: boolean;
	dirty: boolean;
}

const READERS = [
	{ label: "Guild members", value: "guild" },
	{ label: "Everyone", value: "everyone" },
] as const;

const settingsOf = (post: FeedPost): ReplySettings => ({
	approveReplies: post.approveReplies ?? false,
	replyAudience: post.replyAudience ?? "anyone",
});

/** The post's settings as saved, and as picked in the dialog. */
function useSettings(post: FeedPost) {
	const start = { ...settingsOf(post), guildOnly: post.guild?.only ?? null };
	const [saved, setSaved] = useState(start);
	const [picked, setPicked] = useState(start);
	const audience: AudienceChoice<"everyone" | "guild"> | null =
		picked.guildOnly === null
			? null
			: {
					onChange: (next) =>
						setPicked((now) => ({ ...now, guildOnly: next === "guild" })),
					options: [...READERS],
					value: picked.guildOnly ? "guild" : "everyone",
				};
	/** Only what differs from the post, as PATCH …/options takes it. */
	const changes = {
		...(picked.approveReplies === saved.approveReplies
			? {}
			: { approveReplies: picked.approveReplies }),
		...(picked.guildOnly === saved.guildOnly || picked.guildOnly === null
			? {}
			: { guildOnly: picked.guildOnly }),
		...(picked.replyAudience === saved.replyAudience
			? {}
			: { replyAudience: picked.replyAudience }),
	};
	return {
		audience,
		changed: Object.keys(changes).length > 0,
		changes,
		pick: (next: ReplySettings) => setPicked((now) => ({ ...now, ...next })),
		picked,
		setSaved,
	};
}

function EditForm({
	guard,
	onCancel,
	onEdited,
	onSaved,
	post,
}: {
	guard: RefObject<Guard>;
	onCancel: () => void;
	onEdited?: (post: FeedPost) => void;
	onSaved: () => void;
	/** As it was when the dialog opened. */
	post: FeedPost;
}) {
	const [start] = useState(() => {
		const { text, urls } = splitPictures(post.message);
		// A link without its card: the author had removed it.
		const cardOff = post.linkCard === null ? cardLinkOf(post.html) : null;
		return { cardOff, pictures: urls, text };
	});
	const draft = usePostDraft(start);
	const { linkCard, pictures } = draft;
	const settings = useSettings(post);
	const [optionsOpen, setOptionsOpen] = useState(false);
	const applyEdit = useApplyEdit();

	const content = editedContent(post.message, draft.text, pictures.urls);
	const card = linkCardEdit({
		off: linkCard.off,
		url: linkCard.url,
		wasOff: start.cardOff !== null,
	});
	const rewritten = content !== post.message || Object.keys(card).length > 0;
	// A picture on its way is not in `content` yet.
	const dirty = rewritten || settings.changed || !pictures.ready;

	const save = useMutation({
		mutationFn: async () => {
			let next = post;
			if (settings.changed) {
				const { options } = await api.patch<PostOptionsResponse>(
					`/api/social/posts/${post.id}/options`,
					settings.changes
				);
				settings.setSaved(options);
				next = withPostOptions(post, options);
				// Saved for good, also when the text is refused below.
				onEdited?.(next);
			}
			if (rewritten) {
				const answer = await api.patch<{ post: FeedPost }>(
					`/api/social/posts/${post.id}`,
					{ content, ...card }
				);
				next = answer.post;
			}
			return next;
		},
		onError: (error, _input, sent) => {
			pictures.store.failed(sent ?? [], outcomeUncertain(error));
			errorToast(error, "Couldn't save your changes.");
		},
		onMutate: () => pictures.store.send(),
		onSuccess: (next) => {
			onEdited?.(next);
			applyEdit(next);
			toast.success("Post updated");
			onSaved();
		},
	});

	const busy = save.isPending;
	useEffect(() => {
		guard.current = { busy, dirty };
	}, [busy, dirty, guard]);

	return (
		<ComposerCard
			actions={
				<>
					<PostOptionsButton
						audience={settings.audience}
						onChange={settings.pick}
						onOpenChange={setOptionsOpen}
						value={settings.picked}
					/>
					{busy ? null : (
						<Button onClick={onCancel} size="sm" variant="ghost">
							Cancel
						</Button>
					)}
					<Button
						className={SEND_LOOK}
						disabled={
							!(content && pictures.ready) ||
							content.length > POST_MAX_LENGTH ||
							busy
						}
						onClick={() => (dirty ? save.mutate() : onSaved())}
					>
						Save
					</Button>
				</>
			}
			autoFocus
			className="mx-0 my-0"
			draft={draft}
			keepOpen={optionsOpen}
			locked={busy}
		/>
	);
}

/**
 * "Edit" on a post (#1574): the composer it was written in, with its text,
 * pictures and settings, over the page it is on (a bottom drawer on a
 * phone). Closing it with changes asks first; a save that fails keeps
 * everything. `onEdited` hears of the new version.
 */
export function EditPostDialog({
	onEdited,
	onOpenChange,
	open,
	post,
}: {
	onEdited?: (post: FeedPost) => void;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	post: FeedPost;
}) {
	const guard = useRef<Guard>({ busy: false, dirty: false });
	const [asking, setAsking] = useState(false);
	// Each time it opens it starts from the post as it is then.
	const [round, setRound] = useState({ number: 0, open, post });
	if (round.open !== open) {
		setRound(
			open ? { number: round.number + 1, open, post } : { ...round, open }
		);
	}
	const close = () => {
		if (guard.current.busy) {
			return;
		}
		if (guard.current.dirty) {
			setAsking(true);
		} else {
			onOpenChange(false);
		}
	};
	return (
		<Dialog
			onOpenChange={(next) => (next ? onOpenChange(true) : close())}
			open={open}
		>
			<DialogContent className="sm:max-w-[560px]">
				<DialogHeader>
					<DialogTitle>Edit post</DialogTitle>
				</DialogHeader>
				<EditForm
					guard={guard}
					key={round.number}
					onCancel={close}
					onEdited={onEdited}
					onSaved={() => onOpenChange(false)}
					post={round.post}
				/>
				<ConfirmDialog
					confirmLabel="Discard"
					description="The post stays as it was before you opened it."
					destructive
					onConfirm={() => onOpenChange(false)}
					onOpenChange={setAsking}
					open={asking}
					title="Discard your changes?"
				/>
			</DialogContent>
		</Dialog>
	);
}
