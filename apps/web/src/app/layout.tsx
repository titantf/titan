import type { Metadata, Viewport } from "next";
import { cookies, headers } from "next/headers";
import type { ReactNode } from "react";
import { GeistMono, Hanken, MonaSans } from "./fonts";

import "../index.css";
import Providers from "@/components/providers";
import { SeenBadgesScript } from "@/components/site/seen-badges-script";
import { ENV } from "@/env";
import {
	LEGACY_TEAM_COOKIE,
	LOOK_COOKIE,
	lookAttributes,
	parseLook,
} from "@/lib/accent";
import { getFeatureSwitches } from "@/lib/feature-switches";
import { navbarStyle } from "@/lib/navbar";
import { seasonAt } from "@/lib/seasonal-theme";
import { getMe } from "@/lib/session";
import type { Me } from "@/lib/types";

/** The signed-in user for `useMe()`'s first render; undefined if the API failed. */
async function loadInitialMe(): Promise<Me | null | undefined> {
	try {
		return await getMe();
	} catch {
		return undefined;
	}
}

const description =
	"titan.tf: Team Fortress 2 servers, a player economy and the community around them.";

export const metadata: Metadata = {
	description,
	metadataBase: new URL(ENV.NEXT_PUBLIC_APP_URL),
	openGraph: {
		description,
		siteName: "titan.tf",
		type: "website",
	},
	title: { default: "titan.tf", template: "%s · titan.tf" },
	twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
	themeColor: [
		{ color: "#ffffff", media: "(prefers-color-scheme: light)" },
		{ color: "#000000", media: "(prefers-color-scheme: dark)" },
	],
};

export default async function RootLayout({
	children,
}: Readonly<{ children: ReactNode }>) {
	// Per-request CSP nonce set by src/proxy.ts (inline theme script).
	const [headerStore, cookieStore, initialMe, initialSwitches] =
		await Promise.all([
			headers(),
			cookies(),
			loadInitialMe(),
			getFeatureSwitches(),
		]);
	const nonce = headerStore.get("x-nonce") ?? undefined;
	// The look (accent, dark depth, boxed, nav colour) is on <html> from the
	// first byte: no flash of Titan blue, of the wrong page width or of the
	// default nav.
	const look = parseLook(
		cookieStore.get(LOOK_COOKIE)?.value,
		cookieStore.get(LEGACY_TEAM_COOKIE)?.value
	);
	return (
		<html
			className={`${Hanken.variable} ${MonaSans.variable} ${GeistMono.variable}`}
			{...lookAttributes(look)}
			// The seasonal theme hook (lib/seasonal-theme.ts); a ?season= preview
			// changes it on the client.
			data-season={seasonAt() ?? undefined}
			lang="en"
			// The nav colour's custom properties; next-themes adds color-scheme.
			style={navbarStyle(look.navbar)}
			suppressHydrationWarning
		>
			<head>
				<SeenBadgesScript nonce={nonce} />
				{process.env.NODE_ENV === "production" && (
					// A plain tag, not next/script: the server writes it, so no client
					// code ships for it in the shell.
					<script
						async
						data-domain="hype.titan.tf"
						nonce={nonce}
						src="https://data.amajor.ai/js/script.outbound-links.js"
					/>
				)}
			</head>
			<body className="min-h-svh antialiased">
				<Providers
					initialMe={initialMe}
					initialSwitches={initialSwitches}
					nonce={nonce}
				>
					{children}
				</Providers>
			</body>
		</html>
	);
}
