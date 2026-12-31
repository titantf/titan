import { INGAME_HEADER } from "@hype/contracts/ingame";
import {
	OWN_SITE_THEME,
	OWN_SITE_THEME_ITEM,
	siteThemeOfItem,
} from "@hype/contracts/site-themes";
import type { Metadata, Viewport } from "next";
import { cookies, headers } from "next/headers";
import type { CSSProperties, ReactNode } from "react";
import { GeistMono, Hanken, HankenRest, MonaSans, MonaSansRest } from "./fonts";

import "../index.css";
import { IngameLinks } from "@/components/ingame/ingame-links";
import Providers from "@/components/providers";
import { EarlyLiteScript } from "@/components/site/early-lite-script";
import { ListMemoryScript } from "@/components/site/list-memory-script";
import { NavigationWatch } from "@/components/site/navigation-watch";
import { PageThemeScript } from "@/components/site/page-theme-script";
import { StaffConsoleMark } from "@/components/site/staff-console-mark";
import { StreamedPartsScript } from "@/components/site/streamed-parts-script";
import { WornSiteTheme } from "@/components/site-themes/worn-site-theme";
import { ENV } from "@/env";
import { I18nProvider } from "@/i18n/provider";
import { siteI18n } from "@/i18n/server";
import {
	ingameLook,
	LEGACY_TEAM_COOKIE,
	LOOK_COOKIE,
	type Look,
	lookAttributes,
	parseLook,
} from "@/lib/accent";
import { getFeatureSwitches } from "@/lib/feature-switches";
import { navbarStyle } from "@/lib/navbar";
import { seasonAt } from "@/lib/seasonal-theme";
import { DEFAULT_OG_IMAGE, SITE_NAME, TITLE_SUFFIX } from "@/lib/seo";
import { HOME_DESCRIPTION } from "@/lib/seo-site";
import { getMe } from "@/lib/session";
import { ownSiteStyle } from "@/lib/site-own";
import { isStaffPath } from "@/lib/staff-path";
import type { Me } from "@/lib/types";

/** The signed-in user for `useMe()`'s first render; undefined if the API failed. */
async function loadInitialMe(): Promise<Me | null | undefined> {
	try {
		return await getMe();
	} catch {
		return undefined;
	}
}

/**
 * The game's join MOTD (`/welcome`, #1262) is served bare: no client
 * providers, live stream, analytics or badge script, only the page and the
 * site's fonts and styles. The theme is dark unless this browser chose light.
 */
const BARE_PATH = /^\/welcome(?:[/?#]|$)/;
const BARE_THEME_SCRIPT =
	'try{var t=localStorage.getItem("theme");if(t==="light"||(t==="system"&&matchMedia("(prefers-color-scheme: light)").matches)){var d=document.documentElement;d.classList.remove("dark");d.style.colorScheme="light"}}catch(e){}';

/** What the client providers start from. A bare page has none of them. */
const loadShell = async () => {
	const [i18n, initialMe, initialSwitches] = await Promise.all([
		siteI18n(),
		loadInitialMe(),
		getFeatureSwitches(),
	]);
	return { i18n, initialMe, initialSwitches };
};

/** The site around every other page: client providers and panel links. */
function SiteShell({
	children,
	i18n,
	ingame,
	initialMe,
	initialSwitches,
	nonce,
}: Readonly<
	Awaited<ReturnType<typeof loadShell>> & {
		children: ReactNode;
		ingame: boolean;
		nonce?: string;
	}
>) {
	return (
		<>
			{ingame ? <IngameLinks /> : null}
			<StaffConsoleMark />
			{/* The menus' language (#223). The pages are English, so `lang` on
			    <html> stays "en" and translated parts name their own. */}
			<I18nProvider value={i18n}>
				<NavigationWatch />
				<Providers
					initialMe={initialMe}
					initialSwitches={initialSwitches}
					nonce={nonce}
				>
					{children}
				</Providers>
			</I18nProvider>
		</>
	);
}

/**
 * The defaults every page starts from: the title template and the share card
 * (public/og/titan.png with its size and alt). Pages set their own title,
 * description and image through `pageMetadata` (lib/seo.ts).
 */
export const metadata: Metadata = {
	// "./" resolves to each page's own path on titan.tf, so every page names
	// titan.tf as its canonical home (not the old docs host or a query variant).
	alternates: { canonical: "./" },
	description: HOME_DESCRIPTION,
	metadataBase: new URL(ENV.NEXT_PUBLIC_APP_URL),
	openGraph: {
		description: HOME_DESCRIPTION,
		images: [DEFAULT_OG_IMAGE],
		locale: "en_US",
		siteName: SITE_NAME,
		type: "website",
		url: "./",
	},
	title: { default: SITE_NAME, template: `%s · ${TITLE_SUFFIX}` },
	twitter: {
		card: "summary_large_image",
		description: HOME_DESCRIPTION,
		images: [DEFAULT_OG_IMAGE],
		site: "@titan_tf",
	},
};

export const viewport: Viewport = {
	// A phone never zooms out to show something wider than the page: while it
	// does, `fixed` means the bottom of that larger page, and the phone bar
	// scrolls away (titan#2071). Zooming in stays possible.
	minimumScale: 1,
	themeColor: [
		{ color: "#ffffff", media: "(prefers-color-scheme: light)" },
		{ color: "#000000", media: "(prefers-color-scheme: dark)" },
	],
};

export default async function RootLayout({
	children,
}: Readonly<{ children: ReactNode }>) {
	// Per-request CSP nonce set by src/proxy.ts (inline theme script).
	const [headerStore, cookieStore] = await Promise.all([headers(), cookies()]);
	const nonce = headerStore.get("x-nonce") ?? undefined;
	// The game's MOTD panel, as src/proxy.ts saw it (@hype/contracts/ingame).
	const ingame = headerStore.get(INGAME_HEADER) === "1";
	const path = headerStore.get("x-request-path") ?? "";
	const bare = BARE_PATH.test(path);
	// The look (accent, dark depth, site theme, full width, nav colour) is on
	// <html> from the first byte: no flash of Titan blue, of the wrong page
	// width or of the default nav.
	const saved = parseLook(
		cookieStore.get(LOOK_COOKIE)?.value,
		cookieStore.get(LEGACY_TEAM_COOKIE)?.value
	);
	const shell = bare ? null : await loadShell();
	// The site theme (#1784) is the account's: right on a new device too, and
	// gone once signed out. The cookie's stands in where the account is unknown.
	const me = shell?.initialMe;
	// A member's own design (#1947) comes with its colours, or not at all.
	const own =
		me?.flair?.siteTheme === OWN_SITE_THEME_ITEM ? me.flair.siteOwn : undefined;
	const worn: Look =
		me === undefined
			? saved
			: {
					...saved,
					siteTheme: own
						? OWN_SITE_THEME
						: siteThemeOfItem(me?.flair?.siteTheme),
				};
	const look = ingame ? ingameLook(worn) : worn;
	const fonts = [Hanken, HankenRest, MonaSans, MonaSansRest, GeistMono]
		.map((font) => font.variable)
		.join(" ");
	const style: CSSProperties = {
		...navbarStyle(look.navbar),
		...(own ? ownSiteStyle(own.look) : {}),
	};
	return (
		<html
			className={bare ? `${fonts} dark` : fonts}
			{...lookAttributes(look)}
			// Text sized by the panel height (src/ingame.css).
			data-ingame={ingame ? "" : undefined}
			// The seasonal theme hook (lib/seasonal-theme.ts); a ?season= preview
			// changes it on the client.
			data-season={seasonAt() ?? undefined}
			// The staff console has no site theme (StaffConsoleMark).
			data-staff-console={isStaffPath(path) ? "" : undefined}
			lang="en"
			// The custom properties of the nav colour and of an own design;
			// PageThemeScript adds color-scheme.
			style={bare ? { ...style, colorScheme: "dark" } : style}
			suppressHydrationWarning
		>
			<head>
				{bare ? (
					<script
						// biome-ignore lint/security/noDangerouslySetInnerHtml: a fixed script of this repo, no user data.
						dangerouslySetInnerHTML={{ __html: BARE_THEME_SCRIPT }}
						nonce={nonce}
					/>
				) : (
					<>
						<PageThemeScript nonce={nonce} />
						<StreamedPartsScript nonce={nonce} />
						<ListMemoryScript nonce={nonce} />
						<EarlyLiteScript look={look} nonce={nonce} />
					</>
				)}
				{process.env.NODE_ENV === "production" && !bare && (
					// A plain tag, not next/script: the server writes it, so no client
					// code ships for it in the shell.
					<script
						async
						data-domain="titan.tf"
						nonce={nonce}
						src="https://data.amajor.ai/js/script.outbound-links.js"
					/>
				)}
			</head>
			<body className="min-h-svh antialiased">
				{look.siteTheme ? <WornSiteTheme /> : null}
				{shell ? (
					<SiteShell {...shell} ingame={ingame} nonce={nonce}>
						{children}
					</SiteShell>
				) : (
					children
				)}
			</body>
		</html>
	);
}
