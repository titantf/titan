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

export default function Layout({ children }: LayoutProps<"/">) {
	return (
		<html
			className={`${Hanken.variable} ${MonaSans.variable} ${GeistMono.variable}`}
			lang="en"
			suppressHydrationWarning
		>
			<body className="flex min-h-screen flex-col">
				<RootProvider components={{ Link: GuideLink }}>{children}</RootProvider>
			</body>
		</html>
	);
}
