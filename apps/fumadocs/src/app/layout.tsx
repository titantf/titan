import { RootProvider } from "fumadocs-ui/provider/next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import type { Metadata, Viewport } from "next";

import "./global.css";
import { appName, docsUrl } from "@/lib/shared";

export const metadata: Metadata = {
	description:
		"Guides, rules, commands and help for the titan.tf Team Fortress 2 community.",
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
			className={`${GeistSans.variable} ${GeistMono.variable}`}
			lang="en"
			suppressHydrationWarning
		>
			<body className="flex min-h-screen flex-col">
				<RootProvider>{children}</RootProvider>
			</body>
		</html>
	);
}
