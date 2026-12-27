import { RootProvider } from "fumadocs-ui/provider/next";
import { GeistMono } from "geist/font/mono";
import type { Metadata, Viewport } from "next";

import "./global.css";
import { GuideLink } from "@/components/guide-link";
import { appName, docsUrl } from "@/lib/shared";
import { Hanken, MonaSans } from "./fonts";

export const metadata: Metadata = {
	description:
		"Guides, rules, commands and help for the Titan Team Fortress 2 community.",
	metadataBase: new URL(docsUrl),
	title: { default: appName, template: `%s · ${appName}` },
};

export const viewport: Viewport = {
	themeColor: [
		{ color: "#ffffff", media: "(prefers-color-scheme: light)" },
		{ color: "#000000", media: "(prefers-color-scheme: dark)" },
	],
};

/**
 * The site's seasonal look (apps/web/src/lib/seasonal-theme.ts): from 1 Dec
 * up to 16 Jan (UTC) <html> carries `data-season="christmas"`, which turns
 * dark mode into the winter night of global.css. The docs pages are built
 * ahead of time, so the date is read in the browser before the first paint.
 */
const SEASON_SCRIPT =
	'(function(){var d=new Date(),m=d.getUTCMonth();if(m===11||(m===0&&d.getUTCDate()<16)){document.documentElement.setAttribute("data-season","christmas")}})()';

export default function Layout({ children }: LayoutProps<"/">) {
	return (
		<html
			className={`${Hanken.variable} ${MonaSans.variable} ${GeistMono.variable}`}
			lang="en"
			suppressHydrationWarning
		>
			<head>
				<script
					// biome-ignore lint/security/noDangerouslySetInnerHtml: a fixed string, no user input
					dangerouslySetInnerHTML={{ __html: SEASON_SCRIPT }}
				/>
			</head>
			<body className="flex min-h-screen flex-col">
				<RootProvider components={{ Link: GuideLink }}>{children}</RootProvider>
			</body>
		</html>
	);
}
