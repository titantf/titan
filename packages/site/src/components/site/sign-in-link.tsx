"use client";

import type { ComponentProps } from "react";

import { platform } from "@/lib/platform";
import { signInUrlHere, steamSignInUrl } from "@/lib/steam-sign-in";

/**
 * A link that signs in with Steam and comes back to `callbackURL`, for the
 * buttons that need an account. Titan Desktop has no page to go to: there the
 * press starts its own sign-in.
 */
export function SignInLink({
	callbackURL,
	children,
	...props
}: Omit<ComponentProps<"a">, "href" | "onClick"> & { callbackURL: string }) {
	return (
		<a
			{...props}
			href={steamSignInUrl(callbackURL)}
			onClick={(event) => {
				// The address may have gained filters or a #part since it was drawn.
				const href = signInUrlHere(callbackURL);
				event.currentTarget.href = href;
				if (platform().openTab) {
					event.preventDefault();
					platform().signIn(href);
				}
			}}
		>
			{children}
		</a>
	);
}
