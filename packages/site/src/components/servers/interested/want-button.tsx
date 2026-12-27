"use client";

import type { InterestedState } from "@hype/contracts/interested";
import { INTERESTED_JOIN_PARAM } from "@hype/contracts/interested-limits";
import { Button, buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, HandIcon, XIcon, ZapIcon } from "lucide-react";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { SignInLink } from "@/components/site/sign-in-link";
import { useMe } from "@/hooks/use-me";
import { useServerNow } from "@/hooks/use-server-now";

import { useLeaveChallenge } from "../challenge-now/use-challenge";
import { JoinPartyButton } from "../party/join-party-button";
import { showParty } from "../party/show-party";
import { useLeaveQueue } from "../queue/use-queue";
import { helpLine, wantAct } from "./interested-model";
import { useJoinWanted, useSetInterested } from "./use-interested";

const TICK_MS = 20_000;
const BRAND = "bg-brand text-brand-foreground hover:bg-brand/90";
const IN = "bg-brand/20 text-foreground hover:bg-brand/30";

/**
 * lobby: on the Play page's card, which is dark in both themes. row: small, in
 * a row of a server list, with the words alone.
 */
export type WantLook = "lobby" | "page" | "row";

const sizeOf = (look: WantLook) => (look === "row" ? "xs" : "lg");

interface PressProps {
	busy?: boolean;
	children: ReactNode;
	className?: string | undefined;
	look: WantLook;
	/** The name of what it is about; the button alone says "Me too". */
	of: string;
	/** The player is on it. */
	on?: boolean;
	onPress: () => void;
	title: string;
	words: string;
}

function Press({
	busy = false,
	children,
	className,
	look,
	of,
	on,
	onPress,
	title,
	words,
}: PressProps) {
	const shared = {
		"aria-label": `${words}: ${of}`,
		"aria-pressed": on,
		onClick: onPress,
		title,
	};
	return look === "lobby" ? (
		<button
			{...shared}
			className={cn(
				"lobby-secondary min-h-11 w-full justify-center",
				on && "bg-brand/35",
				className
			)}
			disabled={busy}
			type="button"
		>
			{children}
			{words}
		</button>
	) : (
		<Button
			{...shared}
			busy={busy}
			className={cn(on && IN, className)}
			size={sizeOf(look)}
			variant="secondary"
		>
			{look !== "row" && children}
			{words}
		</Button>
	);
}

interface ActProps {
	className?: string | undefined;
	look: WantLook;
	state: InterestedState;
}

/** "Join now", once there are enough players. */
function JoinButton({ className, look, state }: ActProps) {
	const { data: me } = useMe();
	const { busy, press } = useJoinWanted(state);
	const shape = cn(BRAND, look === "lobby" && "min-h-11 w-full", className);
	if (!me) {
		return (
			<SignInLink
				aria-label={`Join now: ${state.title}. Sign in with Steam`}
				callbackURL={`/servers?${new URLSearchParams({ [INTERESTED_JOIN_PARAM]: state.target })}`}
				className={cn(buttonVariants({ size: sizeOf(look) }), shape)}
			>
				<ZapIcon aria-hidden="true" />
				Join now
			</SignInLink>
		);
	}
	return (
		<Button
			aria-label={`Join now: ${state.title}`}
			busy={busy}
			className={shape}
			onClick={press}
			size={sizeOf(look)}
			title="Go to the server where the players meet"
		>
			<ZapIcon aria-hidden="true" />
			Join now
		</Button>
	);
}

/** What the press on "You're in" ends, by how the player takes part. */
const IN_TITLES = {
	challenge: "Press to cancel your challenge",
	party: "Press to open your party",
	pick: "Press to take yourself off the list",
	queue: "Press to leave the queue",
} as const;

/** The player is on it: the press takes them off, or opens their party. */
function InButton({
	className,
	how,
	look,
	state,
}: ActProps & { how: keyof typeof IN_TITLES }) {
	const { set } = useSetInterested();
	const queue = useLeaveQueue();
	const challenge = useLeaveChallenge();
	const press = {
		challenge: () => challenge.mutate(),
		party: showParty,
		pick: () => set(state, false),
		queue: () => queue.mutate(),
	}[how];
	return (
		<Press
			busy={queue.isPending || challenge.isPending}
			className={className}
			look={look}
			of={state.title}
			on
			onPress={press}
			title={IN_TITLES[how]}
			words="You're in"
		>
			<CheckIcon aria-hidden="true" className="size-4" />
		</Press>
	);
}

/** The first press: signed out it is the Steam sign-in link. */
function WantIt({ className, look, state }: ActProps) {
	const pathname = usePathname();
	const now = useServerNow(TICK_MS);
	const { data: me } = useMe();
	const { set } = useSetInterested();
	const words = state.count > 0 ? "Me too" : "I want to play this";
	const title = helpLine(state, now);
	const icon = <HandIcon aria-hidden="true" className="size-4" />;
	if (me) {
		return (
			<Press
				className={className}
				look={look}
				of={state.title}
				onPress={() => set(state, true)}
				title={title}
				words={words}
			>
				{icon}
			</Press>
		);
	}
	return (
		<SignInLink
			aria-label={`${words}: ${state.title}. Sign in with Steam`}
			callbackURL={pathname || "/servers"}
			className={cn(
				look === "lobby"
					? "lobby-secondary min-h-11 w-full justify-center"
					: buttonVariants({ size: sizeOf(look), variant: "secondary" }),
				className
			)}
			title={title}
		>
			{look !== "row" && icon}
			{words}
		</SignInLink>
	);
}

/** Off the list again, while the button beside it does something else. */
function OffButton({ look, state }: Pick<ActProps, "look" | "state">) {
	const { set } = useSetInterested();
	return (
		<Button
			aria-label={`Take me off the list: ${state.title}`}
			onClick={() => set(state, false)}
			size={look === "row" ? "icon-xs" : "icon-lg"}
			title="Take me off the list"
			variant="ghost"
		>
			<XIcon aria-hidden="true" />
		</Button>
	);
}

/**
 * The one button of everything there is to play (#2202), the same in the list
 * on the Play page and on the page of the thing: "Me too", a party to join,
 * "You're in", and "Join now" once there are enough players.
 */
export function WantButton({
	className,
	look = "page",
	state,
}: {
	className?: string;
	look?: WantLook;
	state: InterestedState;
}) {
	const act = wantAct(state);
	const shared = { className, look, state };
	if (act === "here") {
		return (
			<p
				className={cn(
					"flex items-center justify-center text-muted-foreground",
					look === "row" ? "min-h-6 text-xs" : "min-h-9 text-sm",
					className
				)}
			>
				Playing now
			</p>
		);
	}
	if (act === "in") {
		return state.on && state.on !== "playing" ? (
			<InButton {...shared} how={state.on} />
		) : null;
	}
	const button = () => {
		if (act === "party" && state.party) {
			return (
				<JoinPartyButton
					about={state.title}
					asked={state.party.asked}
					className={cn(look === "lobby" && "min-h-11 w-full", className)}
					id={state.party.id}
					joinMode={state.party.joinMode}
					size={sizeOf(look)}
				/>
			);
		}
		return act === "join" ? <JoinButton {...shared} /> : <WantIt {...shared} />;
	};
	return state.mine ? (
		<div
			className={cn(
				"flex items-center gap-1",
				look === "lobby" && "*:first:min-w-0 *:first:shrink"
			)}
		>
			{button()}
			<OffButton look={look} state={state} />
		</div>
	) : (
		button()
	);
}
