"use client";

import type { PartyState } from "@hype/contracts/party";
import type { PartyJoinMode } from "@hype/contracts/party-limits";
import { Button, buttonVariants } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { CheckIcon, UserPlusIcon, UsersIcon } from "lucide-react";
import { usePathname } from "next/navigation";

import { ConfirmDialog } from "@/components/core/confirm-button";
import { SignInLink } from "@/components/site/sign-in-link";
import { useMe } from "@/hooks/use-me";

import { useCancelRequest, useJoinParty } from "./use-party";

const BRAND = "bg-brand text-brand-foreground hover:bg-brand/90";

/**
 * The one button of a party somebody else leads: join it, ask to join it, or
 * take the question back. In another party already it asks before it leaves
 * that one. Signed out it is the Steam sign-in link.
 */
export function JoinPartyButton({
	about,
	asked = false,
	className,
	code,
	id,
	joinMode = "open",
	label = "Join party",
	onJoined,
	size = "lg",
}: {
	/** What the party plays, where several of these stand in a list. */
	about?: string;
	/** The leader has their question already. */
	asked?: boolean;
	className?: string;
	/** From an invite link: opens the party in every join mode. */
	code?: string;
	id: string;
	joinMode?: PartyJoinMode;
	label?: string;
	onJoined?: (state: PartyState) => void;
	size?: "lg" | "sm" | "xs";
}) {
	const pathname = usePathname();
	const { data: me } = useMe();
	const join = useJoinParty(onJoined);
	const cancel = useCancelRequest();
	const said = (text: string) => (about ? `${text}: ${about}` : undefined);
	if (!me) {
		return (
			<SignInLink
				aria-label={said("Sign in to join")}
				callbackURL={pathname || "/servers"}
				className={cn(buttonVariants({ size }), BRAND, className)}
			>
				Sign in to join
			</SignInLink>
		);
	}
	if (asked) {
		return (
			<Button
				aria-label="Asked. Press to take it back"
				aria-pressed={true}
				busy={cancel.isPending}
				className={className}
				onClick={() => cancel.mutate({ id })}
				size={size}
				variant="secondary"
			>
				<CheckIcon aria-hidden="true" />
				Asked
			</Button>
		);
	}
	const asks = joinMode === "ask" && !code;
	const words = asks ? "Ask to join" : label;
	return (
		<>
			<Button
				aria-label={said(words)}
				busy={join.isPending}
				className={cn(!asks && BRAND, className)}
				onClick={() => join.join(code ? { code } : { id })}
				size={size}
				variant={asks ? "secondary" : "default"}
			>
				{asks ? (
					<UserPlusIcon aria-hidden="true" />
				) : (
					<UsersIcon aria-hidden="true" />
				)}
				{words}
			</Button>
			<ConfirmDialog
				confirmLabel="Leave and join"
				description="You can be in one party at a time."
				onConfirm={join.confirm}
				onOpenChange={(open) => {
					if (!open) {
						join.close();
					}
				}}
				open={join.switching}
				title="Leave your party for this one?"
			/>
		</>
	);
}
