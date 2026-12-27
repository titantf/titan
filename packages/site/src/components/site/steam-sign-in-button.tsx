"use client";

import { buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { usePathname, useSearchParams } from "next/navigation";
import { type MouseEvent, Suspense } from "react";

import { useInGame } from "@/hooks/use-in-game";
import { FULL_SIGN_IN_LABEL } from "@/lib/full-sign-in";
import { signInUrlHere, steamSignInUrl } from "@/lib/steam-sign-in";

export function SteamIcon({ className }: { className?: string }) {
	return (
		<svg
			aria-hidden="true"
			className={className}
			fill="currentColor"
			viewBox="0 0 24 24"
			xmlns="http://www.w3.org/2000/svg"
		>
			<path d="M11.98 0C5.67 0 .5 4.86.02 11.04l6.44 2.66a3.38 3.38 0 0 1 1.92-.59l.19.01 2.86-4.15v-.06a4.53 4.53 0 1 1 4.53 4.53h-.1l-4.08 2.91.01.16a3.4 3.4 0 0 1-6.73.68L.44 15.39A12 12 0 1 0 11.98 0Zm-4.45 18.2-1.47-.6a2.55 2.55 0 1 0 1.4-3.4l1.52.63a1.87 1.87 0 1 1-1.45 3.37Zm11.4-9.3a3.02 3.02 0 1 0-6.04 0 3.02 3.02 0 0 0 6.04 0Zm-5.28-.01a2.27 2.27 0 1 1 4.54 0 2.27 2.27 0 0 1-4.54 0Z" />
		</svg>
	);
}

interface SignInProps {
	className?: string;
	label?: string;
	/** Classes of the label text (the rail hides it at icon width). */
	labelClassName?: string;
	/**
	 * The player is signed in from the game and needs the normal sign-in
	 * (#1561): reads "Continue with Steam". On its own when `Me` says so.
	 */
	limited?: boolean;
	/** Label below the `sm` breakpoint (the top bar must fit 320 px, WCAG 1.4.10). */
	shortLabel?: string;
	size?: "sm" | "default" | "lg";
}

function SignInAnchor({
	callbackURL,
	className,
	size = "sm",
	label = "Sign in with Steam",
	labelClassName,
	limited = false,
	shortLabel,
}: SignInProps & { callbackURL: string }) {
	const inGame = useInGame();
	const href = steamSignInUrl(callbackURL);
	// The address may have gained filters or a #part since the link was drawn.
	const aim = (event: MouseEvent<HTMLAnchorElement>) => {
		event.currentTarget.href = signInUrlHere(callbackURL);
	};
	if (limited || inGame) {
		return (
			<a
				className={cn(buttonVariants({ size }), "gap-2", className)}
				href={href}
				onClick={aim}
			>
				<SteamIcon className="size-4" />
				<span className={labelClassName}>{FULL_SIGN_IN_LABEL}</span>
			</a>
		);
	}
	return (
		<a
			className={cn(buttonVariants({ size }), "gap-2", className)}
			href={href}
			onClick={aim}
		>
			<SteamIcon className="size-4" />
			{shortLabel ? (
				<>
					<span className="sm:hidden">{shortLabel}</span>
					<span className="hidden sm:inline">{label}</span>
				</>
			) : (
				<span className={labelClassName}>{label}</span>
			)}
		</a>
	);
}

/** Returns to the current URL, query included (`useSearchParams`). */
function CurrentPageSignIn(props: SignInProps) {
	const pathname = usePathname();
	const search = useSearchParams();
	const current = `${pathname}${search.size ? `?${search.toString()}` : ""}`;
	return (
		<SignInAnchor
			{...props}
			callbackURL={pathname === "/login" ? "/" : current}
		/>
	);
}

/**
 * Plain link to the Steam OpenID flow; returns to `callbackURL` (default: the
 * current page). Without a `callbackURL` the query string is read with
 * `useSearchParams()` under a Suspense boundary whose fallback is the same
 * link without the query: same size, so a late reveal never shifts the page.
 */
export function SteamSignInButton({
	callbackURL,
	...props
}: SignInProps & { callbackURL?: string }) {
	const pathname = usePathname();
	if (callbackURL) {
		return <SignInAnchor {...props} callbackURL={callbackURL} />;
	}
	return (
		<Suspense
			fallback={
				<SignInAnchor
					{...props}
					callbackURL={pathname === "/login" ? "/" : pathname}
				/>
			}
		>
			<CurrentPageSignIn {...props} />
		</Suspense>
	);
}
