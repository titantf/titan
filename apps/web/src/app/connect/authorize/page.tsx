import type { OauthConsentInfo } from "@hype/contracts/oauth-apps";
import type { Metadata, Route } from "next";
import { redirect } from "next/navigation";

import { AuthShell } from "@/components/site/auth-shell";
import { apiGetOrNull } from "@/lib/api";
import { connectLoginPath } from "@/lib/connect-login";
import { NOINDEX } from "@/lib/seo";
import { getMe } from "@/lib/session";

import { BrokenRequest } from "../connect-shell";
import { ConsentForm } from "./consent-form";

export const metadata: Metadata = {
	...NOINDEX,
	// The request is in the address: no other site gets to see it.
	referrer: "no-referrer",
	title: "Sign in with Titan",
};

type Search = Record<string, string | string[] | undefined>;

const one = (value: Search[string]) => (typeof value === "string" ? value : "");

const hostOf = (address: string): string => {
	try {
		return new URL(address).host;
	} catch {
		return "";
	}
};

/**
 * The consent page of Login with Titan (#539). The OAuth provider sends a
 * signed-in player here with the signed request (CONSENT_PATH in
 * packages/auth). Nothing is shared by opening it: the form sends the signed
 * request back, and the provider refuses one that was changed.
 */
export default async function ConnectAuthorizePage({
	searchParams,
}: {
	searchParams: Promise<Search>;
}) {
	const search = await searchParams;
	const me = await getMe();
	if (!me) {
		const query = new URLSearchParams();
		for (const [name, value] of Object.entries(search)) {
			if (typeof value === "string") {
				query.append(name, value);
			}
		}
		redirect((connectLoginPath(query) ?? "/login") as Route);
	}
	const clientId = one(search.client_id);
	const info = clientId
		? await apiGetOrNull<OauthConsentInfo>(
				`/api/oauth-apps/${encodeURIComponent(clientId)}/consent`
			)
		: null;
	const redirectHost = hostOf(one(search.redirect_uri));
	if (!(info && redirectHost)) {
		return (
			<BrokenRequest>
				The app that sent you here is not registered with Titan any more, or
				your account can't use it. Nothing was shared.
			</BrokenRequest>
		);
	}
	return (
		<AuthShell>
			<ConsentForm
				info={info}
				redirectHost={redirectHost}
				sharesProfile={one(search.scope).split(" ").includes("profile")}
				websiteHost={hostOf(info.app.website)}
			/>
		</AuthShell>
	);
}
