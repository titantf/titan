import { buttonVariants } from "@hype/ui/components/button";
import {
	Card,
	CardAction,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { PlusIcon, ReceiptIcon, ServerIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { CardArt } from "@/components/site/card-art";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { StartupFaq } from "@/components/support/startup-faq";
import { SupportTabs } from "@/components/support/support-tabs";

export const metadata: Metadata = {
	description:
		"Crowd-funded community servers: any gamemode, anywhere, fully managed.",
	title: "Sponsored Servers",
};

/** `art` is a card picture in public/art (see CardArt). */
const FEATURES: { art: string; title: string; text: string }[] = [
	{
		art: "/art/tf2/wrench.webp",
		text: "You do not need any technical knowledge of running servers. Your server is run by us and is part of the network.",
		title: "Fully managed",
	},
	{
		art: "/art/currency/xp.webp",
		text: "Your name is featured on the servers you sponsor (server list, server name and chat), and you get a permanent 5X XP boost while playing on them.",
		title: "5X XP boost & featured name",
	},
	{
		art: "/art/tf2/store-package.webp",
		text: "Every monthly payment includes 1X Titan+ Gift Pass per server: use it yourself or gift it to someone else.",
		title: "Titan+",
	},
	{
		art: "/art/drawn/tag.webp",
		text: "All it costs is 4 keys or 6.99 USD each month and we will get your server running.",
		title: "Pricing",
	},
];

export default function StartupsPage() {
	return (
		<PageContainer>
			<SupportTabs />
			<PageHeader
				actions={
					<>
						<Link className={buttonVariants()} href="/startups/order">
							<PlusIcon /> New order
						</Link>
						<Link
							className={buttonVariants({ variant: "outline" })}
							href="/startups/servers"
						>
							<ServerIcon /> My servers
						</Link>
						<Link
							className={buttonVariants({ variant: "ghost" })}
							href="/startups/billing"
						>
							<ReceiptIcon /> Server invoices
						</Link>
					</>
				}
				description="Any gamemode, anywhere. New gamemodes rarely get the light they deserve: hosting is expensive and new servers struggle to keep a stable population. This programme incubates new servers into our network using crowd funds."
				title="Sponsored servers"
			/>

			<section className="mb-8 grid gap-3 sm:grid-cols-2">
				{FEATURES.map((f) => (
					<Card key={f.title} size="sm">
						<CardHeader className="gap-x-3">
							<CardTitle>{f.title}</CardTitle>
							<CardDescription>{f.text}</CardDescription>
							<CardAction>
								<CardArt size="sm" src={f.art} />
							</CardAction>
						</CardHeader>
					</Card>
				))}
				<Card className="sm:col-span-2" size="sm">
					<CardHeader className="gap-x-3">
						<CardAction>
							<CardArt size="sm" src="/art/tf2/service-medal.webp" />
						</CardAction>
						<CardTitle>Recognition</CardTitle>
						<CardDescription>
							Being part of the network gives your server better discoverability
							than starting from nothing. We have been around since 2015 and
							gathered over 360K unique players from over 180 countries. Your
							server also gets our global plugins: your items and experience
							points carry over.
						</CardDescription>
					</CardHeader>
				</Card>
			</section>
			<section aria-labelledby="faq-title" className="space-y-4" id="faq">
				<h2
					className="font-display font-extrabold text-2xl uppercase leading-none"
					id="faq-title"
				>
					Frequently asked
				</h2>
				<StartupFaq />
			</section>
		</PageContainer>
	);
}
