"use client";

import { Dialog, DialogContent, DialogTitle } from "@hype/ui/components/dialog";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";

import { EmailLinkForm } from "@/components/site/email-link-form";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";

const LOGIN = "/login";

/**
 * Whether the dialog is open. A slot keeps its last page, and so this state,
 * through a navigation it doesn't match (the Terms link inside). Away from
 * /login a closed dialog is set to open again, for the next sign-in link.
 */
export function useLoginOpen(pathname: string) {
	const [open, setOpen] = useState(true);
	const isHere = pathname === LOGIN;
	if (!(isHere || open)) {
		setOpen(true);
	}
	return { isHere, open, setOpen };
}

/**
 * Sign-in opened from a link inside the site (`/login`), over the page it
 * was opened from: the intercepted /login (app/(site)/@modal/(.)login,
 * #462). The address is /login, so a refresh or a shared link loads the full
 * page. Closing (the X, Escape, the backdrop, a swipe on a phone) goes Back
 * to that page; the browser's Back closes it the same way. Phones get the
 * usual bottom drawer.
 */
export function SignInDialog({ children }: { children: ReactNode }) {
	const router = useRouter();
	const pathname = usePathname();
	const { isHere, open, setOpen } = useLoginOpen(pathname);
	if (!isHere) {
		return null;
	}
	return (
		<Dialog
			onOpenChange={setOpen}
			onOpenChangeComplete={(next) => {
				if (!next) {
					router.back();
				}
			}}
			open={open}
		>
			<DialogContent>{children}</DialogContent>
		</Dialog>
	);
}

/** The dialog's heading, named for the screen reader. */
export function SignInDialogTitle() {
	return (
		<DialogTitle className="font-semibold text-lg tracking-tight">
			Sign in
		</DialogTitle>
	);
}

interface HistoryEntry {
	url: string | null;
}

interface NavigationHistory {
	currentEntry: { index: number } | null;
	entries: () => HistoryEntry[];
}

/**
 * The page under the dialog, as a path, from the Navigation API's history:
 * the entry before /login. Undefined where the API is missing or the entry
 * is not a page on this site.
 */
function pageUnderneath(): string | undefined {
	const { navigation } = window as Window & {
		navigation?: NavigationHistory;
	};
	const index = navigation?.currentEntry?.index ?? 0;
	const url = index > 0 ? navigation?.entries()[index - 1]?.url : null;
	if (!url) {
		return;
	}
	const previous = new URL(url);
	if (
		previous.origin !== window.location.origin ||
		previous.pathname === LOGIN
	) {
		return;
	}
	return `${previous.pathname}${previous.search}${previous.hash}`;
}

/**
 * Both ways to sign in, back to the page the dialog opened over, not to
 * /login: the home page until that page is known, and where the browser
 * can't say.
 */
export function ReturnHereSignIn() {
	const [callbackURL, setCallbackURL] = useState("/");
	useEffect(() => {
		const page = pageUnderneath();
		if (page) {
			setCallbackURL(page);
		}
	}, []);
	return (
		<>
			<SteamSignInButton
				callbackURL={callbackURL}
				className="w-full"
				size="lg"
			/>
			<EmailLinkForm callbackURL={callbackURL} />
		</>
	);
}
