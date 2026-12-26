import type { OpenParty, PartyPreview } from "@hype/contracts/party";
import { readPartyCode } from "@hype/contracts/party-limits";
import { buttonVariants } from "@hype/ui/components/button";
import type { Metadata } from "next";
import Link from "next/link";
import { cache } from "react";

import { PlayerPicture } from "@/components/player/player-picture";
import { MapPicture } from "@/components/servers/map-picture";
import { PartyLinkAnswer } from "@/components/servers/party/party-link-answer";
import { PageContainer } from "@/components/site/page-header";
import { apiGetOrNull } from "@/lib/api";
import { countLabel } from "@/lib/format";
import { sectionImage } from "@/lib/og/sections";
import { NOINDEX, pageMetadata } from "@/lib/seo";

interface Props {
	params: Promise<{ code: string }>;
}

/** Request-cached so generateMetadata and the page share one API call. */
const load = cache(async (text: string) => {
	const code = readPartyCode(text);
	const found = code
		? await apiGetOrNull<PartyPreview>(`/api/servers/party/link/${code}`)
		: null;
	return code && found?.party ? { code, party: found.party } : null;
});

const nameOf = ({ leader }: OpenParty) =>
	leader ? `${leader.name}'s party` : "A party";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const { code } = await params;
	const link = await load(code);
	if (!link) {
		return { ...NOINDEX, title: "This party is over" };
	}
	const { party } = link;
	const plays = party.title ? ` plays ${party.title} and` : "";
	return {
		...pageMetadata({
			description: `${nameOf(party)}${plays} has room for you: ${party.count} of ${countLabel(party.size, "player")} so far. Join on the site and go to the same server together.`,
			image: sectionImage("servers"),
			path: `/party/${link.code}`,
			title: `Join ${nameOf(party)}`,
		}),
		...NOINDEX,
	};
}

function LinkEnded() {
	return (
		<PageContainer className="max-w-xl">
			<div className="rounded-3xl bg-card px-6 py-12 text-center">
				<h1 className="font-display font-extrabold text-3xl uppercase leading-none">
					This invite has ended
				</h1>
				<p className="mx-auto mt-3 max-w-sm text-muted-foreground text-sm">
					The party is over, or its leader made a new link. Ask them for it, or
					start a party yourself.
				</p>
				<Link
					className={buttonVariants({ className: "mt-6" })}
					href="/servers#parties"
				>
					See parties
				</Link>
			</div>
		</PageContainer>
	);
}

/** /party/[code]: what a party's invite link opens (#2202). */
export default async function PartyLinkPage({ params }: Props) {
	const { code } = await params;
	const link = await load(code);
	if (!link) {
		return <LinkEnded />;
	}
	const { party } = link;
	return (
		<PageContainer className="max-w-xl">
			<article className="overflow-hidden rounded-3xl bg-card text-center">
				<MapPicture
					className="h-40 w-full"
					height={160}
					map={party.map}
					px={576}
					width={576}
				/>
				<div className="flex flex-col items-center gap-3 px-6 pt-6 pb-8">
					<p className="text-muted-foreground text-sm">
						You are invited to join
					</p>
					<h1 className="text-balance font-display font-extrabold text-[clamp(1.75rem,8.6vw,2.5rem)] uppercase leading-[0.95]">
						{nameOf(party)}
					</h1>
					<p className="text-sm">
						{party.title ? `They play ${party.title}.` : "Nothing picked yet."}
					</p>
					<div className="flex items-center gap-3">
						<span aria-hidden="true" className="flex -space-x-2">
							{party.people.map((player) => (
								<PlayerPicture
									className="size-9 ring-2 ring-card"
									key={player.steamId}
									player={player}
								/>
							))}
						</span>
						<p className="text-muted-foreground text-sm tabular-nums">
							{party.count} of {countLabel(party.size, "player")}
						</p>
					</div>
					<div className="mt-3 flex flex-col items-center gap-3">
						<PartyLinkAnswer code={link.code} party={party} />
					</div>
				</div>
			</article>
		</PageContainer>
	);
}
