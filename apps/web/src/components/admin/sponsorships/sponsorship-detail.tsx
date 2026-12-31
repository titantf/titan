"use client";

// One creator sponsorship (/admin/sponsorships/:id, #1363): its facts, the
// approve panel (it gives the YouTuber tag), the sponsor's sponsored servers
// (owner only, their own pages), edit and delete. The page shows its
// conversation below (#1629).
import type { SponsorshipDetail as Detail } from "@hype/contracts/admin-sponsorships";
import { SPONSORSHIP_STATUS_TEXT } from "@hype/contracts/sponsorship-text";
import { Button } from "@hype/ui/components/button";
import type { Route } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Fact } from "@/components/admin/kit/fact";
import { Person } from "@/components/admin/kit/person";
import { StatusPill } from "@/components/admin/kit/status-pill";
import { Panel } from "@/components/admin/kit/surface";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { toast } from "@/lib/toast";

import { SponsorshipDecision } from "./sponsorship-decision";
import { SponsorshipFacts, SponsorshipVideo } from "./sponsorship-facts";
import { STATUS_TONE } from "./sponsorship-text";
import {
	useDeleteSponsorship,
	useRefreshSponsorships,
	useSponsorship,
} from "./use-sponsorships";

/** The Edit button brings its whole form, so it loads after the page. */
const EditSponsorshipButton = dynamic(
	() =>
		import("./sponsorship-editor").then(
			(module) => module.EditSponsorshipButton
		),
	{
		loading: () => (
			<Button disabled variant="secondary">
				Edit
			</Button>
		),
		ssr: false,
	}
);

function DeleteButton({ sponsorship }: { sponsorship: Detail }) {
	const router = useRouter();
	const remove = useDeleteSponsorship(sponsorship.id, () => {
		toast.success("Sponsorship deleted. Its conversation is closed.");
		router.replace("/admin/sponsorships");
	});
	return (
		<ReasonDialog
			confirmLabel="Delete sponsorship"
			description="The sponsorship goes. Its conversation closes but stays under Tickets for the sponsor. A YouTuber tag it gave stays too (change it on the player's page). Logged in the staff log."
			destructive
			onConfirm={(reason) => remove.mutateAsync({ reason })}
			title="Delete this sponsorship?"
			trigger={<Button busy={remove.isPending} variant="destructive" />}
		>
			Delete
		</ReasonDialog>
	);
}

/** The sponsor's sponsored server orders; their pages are the owner's. */
function SponsoredServers({
	servers,
}: {
	servers: Detail["sponsoredServers"];
}) {
	if (servers.length === 0) {
		return <span className="text-muted-foreground">None</span>;
	}
	return (
		<ul className="grid gap-1">
			{servers.map((s) => (
				<li key={s.number}>
					<Link
						className="text-primary underline-offset-4 hover:underline"
						href={`/admin/support/servers/${s.number}` as Route}
					>
						#{s.number} {s.label}
					</Link>{" "}
					<span className="text-muted-foreground">({s.status})</span>
				</li>
			))}
		</ul>
	);
}

export function SponsorshipDetailView({
	id,
	initial,
	canDelete,
	isOwner,
}: {
	id: string;
	initial: Detail;
	/** Admins delete (the API checks the same). */
	canDelete: boolean;
	/** Only the owner opens sponsored server orders. */
	isOwner: boolean;
}) {
	const { data: s = initial } = useSponsorship(id, initial);
	const refresh = useRefreshSponsorships();
	return (
		<div className="grid gap-4">
			<Panel className="grid gap-4">
				<div className="flex flex-wrap items-start justify-between gap-3">
					<Person
						avatar={s.sponsor.avatar}
						id={s.sponsor.id}
						name={s.sponsor.name}
						steamId={s.sponsor.steamId}
						sub={s.sponsor.steamId}
					/>
					<div className="flex flex-wrap items-center gap-2">
						<StatusPill tone={STATUS_TONE[s.status]}>
							{SPONSORSHIP_STATUS_TEXT[s.status]}
						</StatusPill>
						<EditSponsorshipButton key={s.id} sponsorship={s} />
						{canDelete ? <DeleteButton sponsorship={s} /> : null}
					</div>
				</div>
				<SponsorshipVideo link={s.link} />
				<SponsorshipFacts sponsorship={s}>
					{isOwner ? (
						<Fact label="Sponsored servers" long>
							<SponsoredServers servers={s.sponsoredServers} />
						</Fact>
					) : null}
				</SponsorshipFacts>
			</Panel>
			<SponsorshipDecision onDecided={refresh} sponsorship={s} />
		</div>
	);
}
