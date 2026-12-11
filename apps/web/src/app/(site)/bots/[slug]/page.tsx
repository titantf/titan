import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageContainer } from "@/components/site/page-header";
import { BotProfilePage } from "@/components/social/news/bot-profile-page";
import type { BotProfile } from "@/components/social/news/types";
import { apiGetOrNull } from "@/lib/api";

/** Profile addresses are lower-case words joined by hyphens (the server's rule). */
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

interface Props {
	params: Promise<{ slug: string }>;
}

function load(slug: string) {
	return SLUG_RE.test(slug)
		? apiGetOrNull<BotProfile>(`/api/social/bots/${slug}`)
		: Promise.resolve(null);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const profile = await load((await params).slug);
	if (!profile) {
		return { title: "News bot not found" };
	}
	return {
		description: profile.about.slice(0, 250) || undefined,
		title: `${profile.bot.name} (news bot)`,
	};
}

/** A news bot's profile: what it posts, from where, how much, and its latest posts. */
export default async function BotPage({ params }: Props) {
	const { slug } = await params;
	const profile = await load(slug);
	if (!profile) {
		notFound();
	}
	return (
		<PageContainer className="max-w-3xl">
			<BotProfilePage initial={profile} slug={slug} />
		</PageContainer>
	);
}
