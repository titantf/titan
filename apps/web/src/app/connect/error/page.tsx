import type { Metadata } from "next";

import { NOINDEX } from "@/lib/seo";

import { BrokenRequest } from "../connect-shell";

export const metadata: Metadata = {
	...NOINDEX,
	title: "Sign in with Titan",
};

/** What the player reads for each code; the app's own text is never shown. */
const reasonOf = (code: unknown): string => {
	if (code === "invalid_client" || code === "client_disabled") {
		return "The app that sent you here is not registered with Titan.";
	}
	if (code === "invalid_redirect") {
		return "The app that sent you here asked to send you back to an address it did not register with Titan.";
	}
	return "The app that sent you here made a mistake in its request.";
};

/**
 * Where a Login with Titan request ends that has no address to go back to
 * (CONNECT_ERROR_PATH in packages/auth): an unknown app, or an address the
 * app did not register.
 */
export default async function ConnectErrorPage({
	searchParams,
}: {
	searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
	const { error } = await searchParams;
	return (
		<BrokenRequest>
			{reasonOf(error)} Nothing was shared. Only the people who run that app can
			fix this.
		</BrokenRequest>
	);
}
