"use client";

import type { OpenParty } from "@hype/contracts/party";
import { buttonVariants } from "@hype/ui/components/button";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { JoinPartyButton } from "@/components/servers/party/join-party-button";
import { PARTY_HREF } from "@/components/servers/party/party-model";
import { useParty } from "@/components/servers/party/use-party";

const NOTE = "text-muted-foreground text-sm";

/** What an invite link's visitor can do: join, or open it when they are in. */
export function PartyLinkAnswer({
	code,
	party,
}: {
	code: string;
	party: OpenParty;
}) {
	const router = useRouter();
	const mine = useParty().data?.party ?? null;
	if (mine?.id === party.id) {
		return (
			<>
				<Link
					className={buttonVariants({ size: "lg", variant: "secondary" })}
					href={PARTY_HREF}
				>
					Open your party
				</Link>
				<p className={NOTE}>You are in this party.</p>
			</>
		);
	}
	if (party.count >= party.size) {
		return (
			<>
				<Link
					className={buttonVariants({ size: "lg", variant: "secondary" })}
					href="/servers#parties"
				>
					See other parties
				</Link>
				<p className={NOTE}>
					The party is full right now. The link works again when a place is
					free.
				</p>
			</>
		);
	}
	return (
		<JoinPartyButton
			code={code}
			id={party.id}
			onJoined={() => router.push(PARTY_HREF)}
		/>
	);
}
