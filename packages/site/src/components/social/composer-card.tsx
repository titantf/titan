"use client";

import { cn } from "@hype/ui/lib/utils";
import dynamic from "next/dynamic";
import { type ReactNode, useState } from "react";
import { useMe } from "@/hooks/use-me";
import { usePictureAttachments } from "@/hooks/use-picture-attachments";
import { withPictures } from "@/lib/picture-attachments";
import { AuthorAvatar } from "./author";
import { useDraftLinkCard } from "./link-card";
import { MarkdownEditor } from "./markdown-editor";
import type { PostOptionsButton as PostOptionsButtonType } from "./post-options";

export const POST_MAX_LENGTH = 5000;

/*
 * Post options (#788) show once the composer has the focus. The panel's
 * popover, drawer and switches load then, not with every page that has a
 * composer or reads POST_MAX_LENGTH from this file.
 */
export const PostOptionsButton = dynamic(
	() => import("./post-options").then((m) => m.PostOptionsButton),
	{ ssr: false }
) as typeof PostOptionsButtonType;

/* Shown once a picture is picked. */
const PictureStrip = dynamic(
	() => import("./picture-strip").then((m) => m.PictureStrip),
	{ ssr: false }
);

/** White words on a deeper cut of the accent (Jia Wei, 28 Nov 2026): 40%
    darker keeps white at AA (about 6:1 on Titan blue). */
export const SEND_LOOK =
	"rounded-full bg-[color-mix(in_oklch,var(--brand),black_40%)] px-5 font-bold text-white hover:bg-[color-mix(in_oklch,var(--brand),black_48%)]";

/** What a composer opens with: a share's words, or a post to edit (#1574). */
export interface DraftStart {
	/** The link whose card the author had removed. */
	cardOff?: string | null;
	/** Pictures the post has already. */
	pictures?: readonly string[];
	text: string;
}

/** The words, pictures and link card of a post that is being written. */
export function usePostDraft(start: DraftStart) {
	const [text, setText] = useState(start.text);
	const pictures = usePictureAttachments(start.pictures);
	// The card of the draft's first link (#237), which the author may remove.
	const linkCard = useDraftLinkCard(text, start.cardOff);
	// A new key is a new, empty editor.
	const [editorKey, setEditorKey] = useState(0);
	return {
		content: withPictures(text, pictures.urls),
		editorKey,
		/** Empties it (after posting or cancelling). */
		empty: () => {
			setText("");
			linkCard.reset();
			setEditorKey((key) => key + 1);
		},
		linkCard,
		pictures,
		setText,
		text,
	};
}

export type PostDraft = ReturnType<typeof usePostDraft>;

/**
 * The one post composer, for a new post (composer.tsx) and for editing one
 * (edit-post-dialog.tsx, #1574): the player's picture, the text with its
 * tools, the pictures as cards and the link card. `actions` are the buttons
 * at its right end.
 */
export function ComposerCard({
	actions,
	autoFocus,
	children,
	className,
	draft,
	id,
	keepOpen,
	locked,
	onText,
	placeholder = "What's happening? Type @ to mention a player",
}: {
	actions: ReactNode;
	autoFocus?: boolean;
	/** A dialog of the composer's own. */
	children?: ReactNode;
	className?: string;
	draft: PostDraft;
	id?: string;
	/** The options panel has the focus: the tools row stays. */
	keepOpen: boolean;
	/** The post is on its way: its pictures stay as they are. */
	locked: boolean;
	/** Each change of the draft's text. */
	onText?: (text: string) => void;
	placeholder?: string;
}) {
	const me = useMe();
	const { linkCard, pictures } = draft;
	if (!me.data) {
		return null;
	}
	return (
		<div
			// One seamless card: the text sits straight on the card colour with no
			// box of its own, and the toolbar fades in only while it has focus.
			className={cn(
				"mx-4 mt-1 mb-3 flex scroll-mt-28 gap-3 rounded-2xl bg-muted/60 p-3 md:scroll-mt-20",
				className
			)}
			data-quiet-flat=""
			id={id}
			{...pictures.dropZone}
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
					actions={actions}
					autoFocus={autoFocus}
					items
					keepOpen={keepOpen}
					key={draft.editorKey}
					maxLength={POST_MAX_LENGTH - pictures.length}
					minimal
					onChange={(next) => {
						draft.setText(next);
						onText?.(next);
					}}
					onPictures={pictures.add}
					pictures={
						pictures.has || linkCard.preview ? (
							<>
								{pictures.has ? (
									<PictureStrip
										className="pt-1"
										locked={locked}
										pictures={pictures}
									/>
								) : null}
								{linkCard.preview}
							</>
						) : null
					}
					placeholder={placeholder}
					rows={1}
					value={draft.text}
				/>
			</div>
			{children}
		</div>
	);
}
