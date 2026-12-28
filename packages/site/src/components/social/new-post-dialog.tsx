"use client";

import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeftIcon, XIcon } from "lucide-react";
import { type RefObject, useEffect, useRef, useState } from "react";

import { Composer, type GuestbookTarget } from "@/components/social/composer";
import type { FoundDraft } from "@/lib/draft-copies";
import type { DraftSession } from "@/lib/post-draft-session";
import { toast } from "@/lib/toast";
import { keepDraft } from "./draft-toasts";
import { liveDrafts } from "./live-drafts";
import { PostDraftsList } from "./post-drafts-list";

const HEADER_BUTTON = {
	// The cross and the arrow stand over the picture's left edge.
	className: "-ml-1.5",
	size: "icon-sm",
	variant: "ghost",
} as const;

/** The button that had the focus is gone when the list opens. */
const takeFocus = (button: HTMLButtonElement | null) => button?.focus();

/** What is in the window: the post, or the list of drafts. */
function PostWindow({
	current,
	guestbook,
	onPosted,
	startListed,
	userId,
}: {
	/** The draft in the window, for when it closes. */
	current: RefObject<DraftSession | null>;
	guestbook: GuestbookTarget | null;
	onPosted: (session: DraftSession) => void;
	startListed: boolean;
	userId: string;
}) {
	const [session, setSession] = useState(() =>
		liveDrafts.startDraft(userId, guestbook)
	);
	const [listed, setListed] = useState(startListed);
	useEffect(() => {
		current.current = session;
		liveDrafts.keepOnly(session);
	}, [current, session]);

	const goOn = (draft: FoundDraft) => {
		if (draft.id !== session.id) {
			setSession(liveDrafts.openDraft(userId, draft));
			if (draft.guestbook && !draft.guestbook.steamId) {
				toast.info(
					`${draft.guestbook.name} is no longer here, so this is an ordinary post now.`
				);
			}
		}
		setListed(false);
	};

	if (listed) {
		return (
			<>
				<DialogHeader className="z-10 flex-row items-center px-4 md:pt-3">
					<Button
						{...HEADER_BUTTON}
						aria-label="Back to your post"
						onClick={() => setListed(false)}
						ref={takeFocus}
					>
						<ArrowLeftIcon />
					</Button>
					<DialogTitle>Drafts</DialogTitle>
				</DialogHeader>
				<PostDraftsList
					kind="post"
					onDeleted={(id) => {
						if (id === session.id) {
							setSession(liveDrafts.startDraft(userId, guestbook));
						}
					}}
					onOpen={goOn}
					userId={userId}
				/>
			</>
		);
	}
	return (
		<>
			<DialogHeader className="z-10 flex-row items-center justify-between px-4 md:pt-3">
				<DialogClose render={<Button {...HEADER_BUTTON} aria-label="Close" />}>
					<XIcon />
				</DialogClose>
				<DialogTitle className="sr-only">
					{session.guestbook
						? `Write in ${session.guestbook.name}'s guestbook`
						: "New post"}
				</DialogTitle>
				<Button
					className="-mr-2.5 rounded-full font-semibold"
					onClick={() => setListed(true)}
					size="sm"
					variant="ghost"
				>
					Drafts
				</Button>
			</DialogHeader>
			<Composer
				autoFocus
				guestbook={session.guestbook}
				key={session.id}
				onPosted={() => onPosted(session)}
				session={session}
				stage
			/>
		</>
	);
}

/**
 * The post composer over any page (#1552), opened by the plus button. Closing
 * it posts nothing and saves a draft to the account (#240), so a tap beside
 * it loses nothing; "Drafts" lists them. With `guestbook` it writes in that
 * player's guestbook. `startListed`: it opens with the list.
 */
export function NewPostDialog({
	finalFocus,
	guestbook,
	onOpenChange,
	open,
	startListed = false,
	userId,
}: {
	/** What gets the focus back on close, when the window has a fixed opener. */
	finalFocus?: RefObject<HTMLElement | null>;
	guestbook: GuestbookTarget | null;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	startListed?: boolean;
	userId: string;
}) {
	const queryClient = useQueryClient();
	const current = useRef<DraftSession | null>(null);
	return (
		<Dialog
			onOpenChange={(next) => {
				if (!next && current.current) {
					keepDraft(current.current);
				}
				onOpenChange(next);
			}}
			open={open}
		>
			{/* No padding of its own: the composer brings it. The text scrolls
			    between the header and the bottom row (on a phone the drawer
			    does, and both stay pinned). */}
			<DialogContent
				className="flex flex-col gap-0 overflow-hidden p-0 sm:max-w-[560px]"
				finalFocus={finalFocus}
				showCloseButton={false}
			>
				<PostWindow
					current={current}
					guestbook={guestbook}
					onPosted={(session) => {
						// Another draft may be in the window by now.
						if (current.current === session) {
							onOpenChange(false);
						}
						queryClient.invalidateQueries({ queryKey: ["social", "feed"] });
					}}
					startListed={startListed}
					userId={userId}
				/>
			</DialogContent>
		</Dialog>
	);
}
