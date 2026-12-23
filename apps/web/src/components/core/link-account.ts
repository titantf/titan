"use client";

import {
	LINKED_ACCOUNT_NAMES,
	type LinkedAccountProvider,
} from "@hype/contracts/linked-accounts";
import { useMutation } from "@tanstack/react-query";
import { useEffect } from "react";

import { FullSignInError, needsFullSignIn } from "@/lib/full-sign-in";
import { toast } from "@/lib/toast";

import { linkErrorMessage, withoutLinkError } from "./link-errors";
import { errorMessage } from "./use-settings";

/**
 * Starts linking Discord or GitHub. The provider sends the player back to
 * `returnTo`, or else to the page they started from, whether it worked or not:
 * call `useLinkErrorToast` on that page too.
 */
export function useLinkAccount(
	provider: LinkedAccountProvider,
	returnTo?: string
) {
	return useMutation({
		mutationFn: async () => {
			const back = returnTo ?? withoutLinkError(window.location.href);
			// Loaded on the press: only this needs the auth client.
			const { authClient } = await import("@/lib/auth-client");
			const result = await authClient.linkSocial({
				callbackURL: back,
				errorCallbackURL: back,
				provider,
			});
			// The in-game sign-in may not link accounts (#1561).
			if (needsFullSignIn(result.error)) {
				throw new FullSignInError();
			}
			if (result.error) {
				throw new Error(
					result.error.message ??
						`Could not connect ${LINKED_ACCOUNT_NAMES[provider]}`
				);
			}
		},
		onError: (failure) => toast.error(errorMessage(failure)),
	});
}

/** Says once why a link failed when it came back, then cleans the address. */
export function useLinkErrorToast() {
	useEffect(() => {
		const { href, search } = window.location;
		const code = new URLSearchParams(search).get("error");
		if (code) {
			toast.error(linkErrorMessage(code));
			window.history.replaceState(null, "", withoutLinkError(href));
		}
	}, []);
}
