"use client";

import type { HireMine, HireOfferView } from "@hype/contracts/hire";
import {
	HIRE_KIND_TEXT,
	HIRE_KINDS,
	type HireKind,
} from "@hype/contracts/hire-rules";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { ToggleGroup, ToggleGroupItem } from "@hype/ui/components/toggle-group";
import { HandshakeIcon } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { OnlineDot } from "@/components/core/presence-dot";
import { RememberedReset } from "@/components/site/remembered-list";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";

import { HireDialog } from "./hire-dialog";
import { HirePerson } from "./hire-person";

const ALL = "all";
const FILTERS = [
	{ label: "All offers", value: ALL },
	...HIRE_KINDS.map((kind) => ({ label: HIRE_KIND_TEXT[kind], value: kind })),
];

function KindFilter({ kind }: { kind: HireKind | null }) {
	const router = useRouter();
	return (
		<div className="flex flex-wrap items-center gap-2 rounded-xl bg-muted/50 p-2">
			<ToggleGroup
				aria-label="Kind of offer"
				className="flex-wrap"
				onValueChange={(value) => {
					const [next] = value as string[];
					if (next) {
						router.push(
							(next === ALL ? "/hire" : `/hire?kind=${next}`) as Route,
							{ scroll: false }
						);
					}
				}}
				size="sm"
				value={[kind ?? ALL]}
				variant="outline"
			>
				{FILTERS.map(({ label, value }) => (
					<ToggleGroupItem key={value} value={value}>
						{label}
					</ToggleGroupItem>
				))}
			</ToggleGroup>
			<RememberedReset />
		</div>
	);
}

function OfferCard({
	action,
	offer,
}: {
	action: ReactNode;
	offer: HireOfferView;
}) {
	return (
		<li className="space-y-3 rounded-xl bg-muted/40 p-3">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<HirePerson
					player={offer.player}
					sub={
						offer.reputation === 0
							? HIRE_KIND_TEXT[offer.kind]
							: `${HIRE_KIND_TEXT[offer.kind]}, trade reputation ${offer.reputation > 0 ? "+" : ""}${offer.reputation}`
					}
				/>
				{action}
			</div>
			<div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
				<span className="inline-flex items-center gap-1 font-medium">
					<CurrencyAmount amount={offer.pricePerMinute} currency="gems" /> per
					minute
				</span>
				<span className="text-muted-foreground">
					{offer.minMinutes === offer.maxMinutes
						? `${offer.minMinutes} minutes`
						: `${offer.minMinutes} to ${offer.maxMinutes} minutes`}
				</span>
				{offer.online ? (
					<span className="inline-flex items-center gap-1.5 text-muted-foreground">
						<OnlineDot /> On the Idle server
					</span>
				) : null}
			</div>
			{offer.note ? (
				<p className="wrap-anywhere text-sm">{offer.note}</p>
			) : null}
		</li>
	);
}

/** Everybody's offers, those on the Idle server first. */
export function OfferBoard({
	feePercent,
	kind,
	mine,
	offers,
	steamId,
}: {
	feePercent: number;
	kind: HireKind | null;
	mine: HireMine | null;
	offers: readonly HireOfferView[];
	/** My SteamID, null while signed out. */
	steamId: string | null;
}) {
	const shown = offers.filter((offer) => !kind || offer.kind === kind);
	const actionOf = (offer: HireOfferView) => {
		const quiet = (text: string) => (
			<span className="text-muted-foreground text-xs">{text}</span>
		);
		if (offer.player.steamId === steamId) {
			return quiet("Your offer");
		}
		if (!offer.online) {
			return quiet("Not on the Idle server");
		}
		return mine && steamId ? (
			<HireDialog
				feePercent={feePercent}
				mine={mine}
				offer={offer}
				steamId={steamId}
			/>
		) : (
			<SteamSignInButton callbackURL="/hire" size="sm" />
		);
	};
	return (
		<section
			aria-label="Offers"
			className="space-y-4 rounded-2xl bg-card p-4 sm:p-5"
		>
			<KindFilter kind={kind} />
			{shown.length > 0 ? (
				<ul className="grid gap-3">
					{shown.map((offer) => (
						<OfferCard action={actionOf(offer)} key={offer.id} offer={offer} />
					))}
				</ul>
			) : (
				<Empty className="rounded-xl bg-muted/40">
					<EmptyHeader>
						<HandshakeIcon className="mx-auto size-8 text-muted-foreground" />
						<EmptyTitle>No offers right now</EmptyTitle>
						<EmptyDescription>
							Put up your own and others can take it while you are on the Idle
							server.
						</EmptyDescription>
					</EmptyHeader>
				</Empty>
			)}
		</section>
	);
}
