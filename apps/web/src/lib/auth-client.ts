import {
	ac,
	roles,
	steamClient,
	userAdditionalFields,
} from "@hype/auth/client";
import { polarClient } from "@polar-sh/better-auth/client";
import { adminClient, inferAdditionalFields } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

import { ENV } from "@/env";
import { authFetch } from "@/lib/auth-fetch";

/**
 * Better Auth client. Auth endpoints live under this web origin
 * (`/api/auth/*` is rewritten to the API server), so cookies are first-party.
 */
export const authClient = createAuthClient({
	baseURL:
		typeof window === "undefined"
			? ENV.NEXT_PUBLIC_APP_URL
			: window.location.origin,
	fetchOptions: { customFetchImpl: authFetch },
	plugins: [
		steamClient(),
		adminClient({ ac, roles }),
		inferAdditionalFields(userAdditionalFields),
		polarClient(),
	],
});

export { steamSignInUrl } from "@/lib/steam-sign-in";
