"use client";

// The friend buttons (#149): Add friend, Requested, Accept and Decline, and
// Friends (which removes). Friends are players who follow each other, so they
// stand beside or in place of the Follow button.
import { Button } from "@hype/ui/components/button";
import {
	CheckIcon,
	ClockIcon,
	UserCheckIcon,
	UserPlusIcon,
	XIcon,
} from "lucide-react";

import { ConfirmButton } from "@/components/core/confirm-button";
import { FollowButton } from "@/components/social/follow-button";
import {
	type FollowLink,
	useFollowLink,
	useViewerSteamId,
} from "@/components/social/follow-queries";

import { useFriendAction, useFriendStatus } from "./friend-queries";
import { PostBellButton } from "./post-bell";

interface Player {
	name: string;
	steamId: string;
}

/** "Friends": opens the question that says what removing does. */
function RemoveFriendButton({ name, steamId }: Player) {
	const act = useFriendAction(steamId, name);
	return (
		<ConfirmButton
			busy={act.isPending}
			className="min-w-24"
			confirmLabel="Remove friend"
			description={`You stop following ${name}, so you are no longer friends. ${name} still follows you until they unfollow, and is not told. If you become friends again, the friendship starts from day one.`}
			destructive
			label={`Friends with ${name}. Remove friend`}
			onConfirm={() => act.mutate("remove")}
			title={`Remove ${name} from your friends?`}
		>
			<UserCheckIcon />
			Friends
		</ConfirmButton>
	);
}

/** The row button of your own friends list: Friends, or Follow back after. */
export function FriendRowButton({
	name,
	seed,
	steamId,
}: Player & { seed: FollowLink }) {
	const link = useFollowLink(steamId, seed).data ?? seed;
	return link.followedBy && link.following ? (
		<RemoveFriendButton name={name} steamId={steamId} />
	) : (
		<FollowButton seed={seed} steamId={steamId} />
	);
}

/** Accept (you follow them back) or Decline (they are not told). */
export function AnswerButtons({ name, steamId }: Player) {
	const act = useFriendAction(steamId, name);
	const sending = act.isPending ? act.variables : null;
	return (
		<div className="flex shrink-0 gap-2">
			<Button
				aria-label={`Accept the friend request of ${name}`}
				busy={sending === "accept"}
				disabled={act.isPending}
				onClick={() => act.mutate("accept")}
				size="sm"
				title={`You follow ${name} back, which makes you friends`}
			>
				<CheckIcon />
				Accept
			</Button>
			<Button
				aria-label={`Decline the friend request of ${name}`}
				busy={sending === "decline"}
				disabled={act.isPending}
				onClick={() => act.mutate("decline")}
				size="sm"
				title={`${name} is not told and still follows you`}
				variant="outline"
			>
				<XIcon />
				<span className="max-sm:sr-only">Decline</span>
			</Button>
		</div>
	);
}

/** "Requested": takes your request back, after a question. */
export function RequestedButton({
	compact = false,
	name,
	steamId,
}: Player & {
	/** Icon only on phones, beside the Follow button of a profile. */
	compact?: boolean;
}) {
	const act = useFriendAction(steamId, name);
	return (
		<ConfirmButton
			busy={act.isPending}
			confirmLabel="Take it back"
			description={`${name} no longer sees your request. You keep following ${name}.`}
			label={`Friend request sent to ${name}. Take it back`}
			onConfirm={() => act.mutate("cancel")}
			title="Take your friend request back?"
		>
			<ClockIcon />
			<span className={compact ? "max-sm:sr-only" : undefined}>Requested</span>
		</ConfirmButton>
	);
}

function AddFriendButton({ name, steamId }: Player) {
	const act = useFriendAction(steamId, name);
	return (
		<Button
			aria-label={`Add friend: ${name}`}
			busy={act.isPending}
			onClick={() => act.mutate("request")}
			size="sm"
			title={`Follow ${name} and ask them to follow you back`}
			variant="outline"
		>
			<UserPlusIcon />
			<span className="max-sm:sr-only">Add friend</span>
		</Button>
	);
}

/**
 * What a visitor can do on a profile: the Follow button, with the friend
 * button that fits. When they follow you already, "Follow back" makes you
 * friends, so there is nothing to ask for. Following has the bell for new
 * posts beside it (#5094).
 */
export function ProfileFriendActions({ name, steamId }: Player) {
	const viewer = useViewerSteamId();
	const link = useFollowLink(steamId).data;
	const friend = useFriendStatus(steamId).data;
	if (viewer && link?.followedBy && link.following) {
		return (
			<>
				<RemoveFriendButton name={name} steamId={steamId} />
				<PostBellButton name={name} steamId={steamId} />
			</>
		);
	}
	if (viewer && link?.followedBy && friend?.state === "received") {
		return <AnswerButtons name={name} steamId={steamId} />;
	}
	return (
		<>
			<FollowButton prompt steamId={steamId} />
			<PostBellButton name={name} steamId={steamId} />
			{viewer && friend && link && !link.followedBy ? (
				<FriendRequestButton
					name={name}
					sent={friend.state === "sent" && link.following}
					steamId={steamId}
				/>
			) : null}
		</>
	);
}

function FriendRequestButton({ sent, ...player }: Player & { sent: boolean }) {
	return sent ? (
		<RequestedButton compact {...player} />
	) : (
		<AddFriendButton {...player} />
	);
}
