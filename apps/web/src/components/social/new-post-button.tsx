"use client";

import { PlusIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useRef, useState } from "react";

import { fillsWindow } from "@/components/site/full-window";
import { useMe } from "@/hooks/use-me";
import { useGuestbookTarget } from "./guestbook-target";

/* The composer is a chunk of its own, loaded once a player reaches for it. */
const loadDialog = () => import("@/components/social/new-post-dialog");
const preloadDialog = () => {
	loadDialog().catch(() => undefined);
};
const NewPostDialog = dynamic(() => loadDialog().then((m) => m.NewPostDialog), {
	ssr: false,
});

/**
 * The plus button in the bottom right corner of every page (#1552): it opens
 * the post composer, a drawer from the bottom on phones. Mounted once, in the
 * site shell. Signed in only, and not on a page whose own controls fill that
 * corner (full-window.ts). Where it sits, and how the other things in the
 * corner make room for it, is site/corner.css. On another player's profile it
 * writes in their guestbook.
 */
export function NewPostButton() {
	const me = useMe();
	const pathname = usePathname();
	const guestbook = useGuestbookTarget();
	const button = useRef<HTMLButtonElement>(null);
	const [open, setOpen] = useState(false);
	const [mounted, setMounted] = useState(false);
	if (!me.data || fillsWindow(pathname)) {
		return null;
	}
	const label = guestbook
		? `Write in ${guestbook.name}'s guestbook`
		: "Write a post";
	return (
		<>
			<button
				aria-expanded={open}
				aria-haspopup="dialog"
				aria-label={label}
				className="corner-float fixed right-4 z-30 flex size-12 items-center justify-center rounded-full bg-brand text-brand-foreground shadow-[0_8px_24px_-8px_rgb(0_0_0/0.5)] outline-none transition-[background-color,scale] duration-200 hover:bg-brand/90 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-4 active:scale-90 print:hidden"
				data-post-button=""
				onClick={() => {
					setMounted(true);
					setOpen(true);
				}}
				onFocus={preloadDialog}
				onPointerEnter={preloadDialog}
				ref={button}
				title={label}
				type="button"
			>
				<PlusIcon aria-hidden="true" className="size-6" />
			</button>
			{mounted ? (
				<NewPostDialog
					finalFocus={button}
					guestbook={guestbook}
					key={me.data.user.id}
					onOpenChange={setOpen}
					open={open}
					userId={me.data.user.id}
				/>
			) : null}
		</>
	);
}
