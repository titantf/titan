"use client";

import { PLUS_SUPPORT } from "@hype/contracts/plus-support";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardAction,
	CardDescription,
	CardFooter,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import {
	Tabs,
	TabsContent,
	TabsList,
	TabsScroller,
	TabsTrigger,
} from "@hype/ui/components/tabs";
import { useQuery } from "@tanstack/react-query";
import {
	CheckCircle2Icon,
	CreditCardIcon,
	GiftIcon,
	KeyRoundIcon,
	SettingsIcon,
	SparklesIcon,
	TrophyIcon,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { BrandCard } from "@/components/items/brand-cards/brand-card";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { QueryError } from "@/components/site/query-state";
import { RelativeTime } from "@/components/site/relative-time";
import { useMe } from "@/hooks/use-me";
import { scrollBehavior } from "@/lib/a11y";
import { api } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import { steamSignInUrl } from "@/lib/steam-sign-in";
import { PlusDiscordRow } from "./plus-discord";
import { KeysCard, SubscribeCard, TrialCard } from "./plus-join";
import { PlusLoyalty } from "./plus-loyalty";
import { GAME_PERKS, WEBSITE_PERKS } from "./plus-perks";
import { GoalCard, PerkGrid, TopSubscribers } from "./plus-showcase";
import { PlusTry } from "./plus-try";
import { TRY_PERKS, type TryPerk } from "./plus-try-perks";
import { PlusMemberTabs, usePlusTab } from "./plus-your-perks";
import type { PlusPage, PlusStatus } from "./types";

/** Who is signed in comes from the session, never from a missing status. */
function offersFirstTime(status: PlusPage["status"], signedIn: boolean) {
	return status ? status.firstTimeOffer : !signedIn;
}

/** Lifetime Titan+ has nothing to subscribe to: the server refuses it too. */
const offersCard = (data: PlusPage | undefined) =>
	Boolean(data?.checkoutAvailable && !data.status?.lifetime);

/**
 * plus.php: status, purchase options, free trial, gifting, perks, top
 * subscribers. Members also get Your perks, every Titan+ setting (#913).
 */
export function PlusView({ initial }: { initial: PlusPage | null }) {
	const { data, error, refetch } = useQuery({
		initialData: initial ?? undefined,
		queryFn: () => api.get<PlusPage>("/api/commerce/plus"),
		queryKey: ["commerce", "plus"],
	});
	const { data: me } = useMe();
	const status = data?.status ?? null;
	const firstTimeOffer = offersFirstTime(status, Boolean(me));
	const member = Boolean(status?.active);
	// Only a real server cost makes a goal; none yet, so no card (#954).
	const goal = data?.goal ?? null;
	// Card checkout off: no Subscribe tab at all (no dead button); Keys first.
	const card = offersCard(data);
	const tradeUrl = data?.tradeUrl ?? null;
	const [tab, selectTab] = usePlusTab();
	const [tryPerk, setTryPerk] = useState<TryPerk>("Custom tag");
	const tryIt = (title: string) => {
		if (TRY_PERKS.has(title)) {
			setTryPerk(title as TryPerk);
			document
				.getElementById("try")
				?.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
		}
	};

	const plan = (
		<>
			{firstTimeOffer ? (
				<div className="mb-6 rounded-lg bg-tint p-4 text-sm">
					<strong>Never subscribed to Titan+ before?</strong>{" "}
					<span className="text-muted-foreground">
						Your first subscription comes with one extra month for free.
						Claiming the free trial forfeits this bonus.
					</span>
				</div>
			) : null}

			<PlusTry member={member} onPick={setTryPerk} perk={tryPerk} />

			<div
				className={
					goal ? "grid gap-6 lg:grid-cols-[1fr_300px]" : "max-w-3xl space-y-6"
				}
			>
				<Tabs
					defaultValue={card ? "subscribe" : "keys"}
					key={card ? "card" : "keys"}
				>
					<TabsList className="w-full sm:w-fit">
						{card ? (
							<TabsTrigger value="subscribe">
								<CreditCardIcon />
								Subscribe
							</TabsTrigger>
						) : null}
						<TabsTrigger value="keys">
							<KeyRoundIcon />
							Keys
						</TabsTrigger>
						<TabsTrigger value="trial">
							<SparklesIcon />
							Free trial
						</TabsTrigger>
						<TabsTrigger value="gift">
							<GiftIcon />
							Gift
						</TabsTrigger>
					</TabsList>
					{card ? (
						<TabsContent className="pt-3" value="subscribe">
							<SubscribeCard
								available
								paymentFailed={Boolean(status?.paymentFailed)}
								plan={data?.cardPlan}
								renewing={Boolean(status?.renewing)}
								tradeUrl={tradeUrl}
							/>
						</TabsContent>
					) : null}
					<TabsContent className="pt-3" value="keys">
						<KeysCard tradeUrl={tradeUrl} />
					</TabsContent>
					<TabsContent className="pt-3" value="trial">
						<TrialCard
							claimed={Boolean(status?.trialClaimed)}
							groupUrl={data?.steamGroupUrl ?? ""}
							lifetime={Boolean(status?.lifetime)}
						/>
					</TabsContent>
					<TabsContent className="pt-3" value="gift">
						<Card size="sm">
							<CardHeader>
								<CardTitle>Gift Titan+</CardTitle>
								<CardDescription>
									Titan+ passes can be bought with gems in the Gift Shop and
									sent to any player. They activate the subscription when used
									from the inventory.
								</CardDescription>
								<CardAction className="aspect-[1000/630] w-32 sm:w-44">
									<BrandCard
										label="Titan+ Access Pass"
										spec={{ kind: "plus" }}
									/>
								</CardAction>
							</CardHeader>
							<CardFooter>
								<Button nativeButton={false} render={<Link href="/gifts" />}>
									<GiftIcon />
									Open the Gift Shop
								</Button>
							</CardFooter>
						</Card>
					</TabsContent>
				</Tabs>
				{goal ? <GoalCard goal={goal} /> : null}
			</div>

			<PlusDiscordRow
				className="mt-6"
				returnTo="/plus"
				signedIn={Boolean(me)}
			/>

			{status ? (
				<div className="mt-8">
					<PlusLoyalty
						active={status.active}
						months={status.loyalty?.months ?? 0}
					/>
				</div>
			) : null}

			<Tabs className="mt-8" defaultValue="game">
				<TabsScroller>
					<TabsList variant="line">
						<TabsTrigger value="game">Game perks</TabsTrigger>
						<TabsTrigger value="website">Website perks</TabsTrigger>
						<TabsTrigger value="top">
							<TrophyIcon />
							Top subscribers
						</TabsTrigger>
					</TabsList>
				</TabsScroller>
				<TabsContent className="pt-3" value="game">
					<PerkGrid onTry={tryIt} perks={GAME_PERKS} tryable={TRY_PERKS} />
				</TabsContent>
				<TabsContent className="pt-3" value="website">
					<PerkGrid onTry={tryIt} perks={WEBSITE_PERKS} tryable={TRY_PERKS} />
				</TabsContent>
				<TabsContent className="pt-3" value="top">
					<TopSubscribers rows={data?.topSubscribers ?? []} />
				</TabsContent>
			</Tabs>
		</>
	);

	return (
		<PageContainer>
			<PageHeader
				actions={
					<StatusPill
						onPersonalize={() => selectTab("perks")}
						plus={me?.plus ?? null}
						status={status}
					/>
				}
				description={
					status?.active
						? `${PLUS_SUPPORT.thanks} Your perks and their settings are below.`
						: `${PLUS_SUPPORT.lead} Subscribers keep the servers running and get perks in game and on the website.`
				}
				title="Titan+"
			/>
			{error && !data ? (
				<div className="mb-6">
					<QueryError
						error={error}
						onRetry={() => refetch()}
						title="Couldn't load Titan+ details"
					/>
				</div>
			) : null}

			{member ? (
				<PlusMemberTabs onSelect={selectTab} plan={plan} tab={tab} />
			) : (
				<div>{plan}</div>
			)}
		</PageContainer>
	);
}

/** How long it lasts. A card pays for the next month, so that one does not expire. */
function PlusLasts({ status }: { status: PlusStatus }) {
	if (status.lifetime) {
		return "Lifetime Titan+";
	}
	return status.renewing ? (
		"Renews every month"
	) : (
		<>
			Expires <RelativeTime date={status.plusUntil ?? Date.now()} />
		</>
	);
}

function StatusPill({
	onPersonalize,
	plus,
	status,
}: {
	/** Members: opens Your perks. */
	onPersonalize: () => void;
	/** `Me.plus`, for a page whose status didn't load; null signed out. */
	plus: boolean | null;
	status: PlusPage["status"];
}) {
	if (!status?.active) {
		return status || plus !== null ? (
			<Badge variant="outline">
				{!status && plus ? "Subscribed" : "Not subscribed"}
			</Badge>
		) : (
			<Button
				nativeButton={false}
				render={<a href={steamSignInUrl("/plus")} />}
				variant="outline"
			>
				Sign in to see your status
			</Button>
		);
	}
	return (
		<div className="flex flex-wrap items-center gap-2">
			<Button
				nativeButton={false}
				render={<Link href="/billing" />}
				title={status.plusUntil ? formatDateTime(status.plusUntil) : ""}
			>
				<CheckCircle2Icon />
				<PlusLasts status={status} />
			</Button>
			<Button onClick={onPersonalize} variant="outline">
				<SettingsIcon />
				Personalize
			</Button>
		</div>
	);
}
