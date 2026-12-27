"use client";

import { CHALLENGE_TITLE_MAX } from "@hype/contracts/challenge-now-limits";
import type { PlaceTarget } from "@hype/contracts/law-fit";
import { Button, buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { SwordsIcon, XIcon } from "lucide-react";
import { usePathname } from "next/navigation";
import { useMemo } from "react";
import {
	canChallenge,
	contractTarget,
	isAskedFor,
} from "@/components/servers/challenge-now/challenge-model";
import {
	useChallenge,
	useChallengeTargets,
	useLeaveChallenge,
	useStartChallenge,
} from "@/components/servers/challenge-now/use-challenge";
import { SignInLink } from "@/components/site/sign-in-link";
import { useMe } from "@/hooks/use-me";

/** For a place that a server can run: ask for it, or end the request. */
function PlayerButton({
	className,
	target,
	title,
}: {
	className?: string | undefined;
	target: PlaceTarget;
	title: string;
}) {
	const { data: state } = useChallenge({ ask: true });
	const start = useStartChallenge();
	const leave = useLeaveChallenge();
	if (isAskedFor(state, target)) {
		return (
			<Button
				busy={leave.isPending}
				className={className}
				onClick={() => leave.mutate()}
				variant="outline"
			>
				<XIcon aria-hidden="true" />
				Cancel challenge
			</Button>
		);
	}
	return (
		<Button
			busy={start.isPending}
			className={className}
			onClick={() =>
				start.mutate({ target, title: title.slice(0, CHALLENGE_TITLE_MAX) })
			}
			title="Get a server with it right now"
		>
			<SwordsIcon aria-hidden="true" />
			Challenge now
		</Button>
	);
}

/** The player's button; signed out it is the Steam sign-in link. */
function TargetButton({
	className,
	target,
	title,
}: {
	className?: string | undefined;
	target: PlaceTarget;
	title: string;
}) {
	const pathname = usePathname();
	const { data: me, isPending } = useMe();
	if (isPending) {
		return null;
	}
	if (!me) {
		return (
			<SignInLink
				callbackURL={pathname || "/leaderboards/missions"}
				className={cn(buttonVariants(), className)}
			>
				<SwordsIcon aria-hidden="true" />
				Sign in to challenge
			</SignInLink>
		);
	}
	return <PlayerButton className={className} target={target} title={title} />;
}

/**
 * "Challenge now" on a mission's page (#1894): a server that has it on, or an
 * empty one that changes to it, then the site connects the player. Nothing
 * shows, and nothing takes up room, when none of our servers can run it.
 */
export function ChallengeNowButton({
	className,
	map,
	mission,
	title,
}: {
	className?: string;
	map: string;
	/** Popfile name without ".pop"; a map's own mission has the map's name. */
	mission: string;
	/** What the mission is called on the page. */
	title: string;
}) {
	const { data: targets } = useChallengeTargets();
	const target = useMemo<PlaceTarget>(
		() => ({ kind: "mission", map, mission }),
		[map, mission]
	);
	const shown = useMemo(() => canChallenge(targets, target), [targets, target]);
	return shown ? (
		<TargetButton className={className} target={target} title={title} />
	) : null;
}

/**
 * The same on a running contract, a campaign's step or the community contract
 * whose next task only counts on certain maps, missions or modes.
 */
export function ChallengeContractButton({
	className = "w-full",
	contract,
	title,
}: {
	className?: string;
	contract: Parameters<typeof contractTarget>[0];
	title: string;
}) {
	const { data: targets } = useChallengeTargets();
	const target = useMemo(
		() => contractTarget(contract, targets),
		[contract, targets]
	);
	return target ? (
		<TargetButton className={className} target={target} title={title} />
	) : null;
}
