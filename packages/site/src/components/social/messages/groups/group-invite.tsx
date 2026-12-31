"use client";

import { Button } from "@hype/ui/components/button";
import type { Route } from "next";
import { useRouter } from "next/navigation";

import { countLabel } from "@/lib/format";

import { useAnswerInvite } from "./group-actions";
import { GroupAvatar } from "./group-avatar";
import type { ChatInviteView } from "./group-queries";
import { chatAddress } from "./group-text";

/**
 * An invite into a group: its name, its picture, how many are in it and who
 * asked. Nothing of what is written there shows before it is accepted.
 */
export function GroupInvite({ invite }: { invite: ChatInviteView }) {
	const { by, id, memberCount, name, picture } = invite;
	const router = useRouter();
	const answer = useAnswerInvite(id);
	const accept = () =>
		answer.mutate("accept", {
			onSuccess: () => {
				router.push(chatAddress(id) as Route);
				// The page can be open at this address already, without the chat.
				router.refresh();
			},
		});
	const players = countLabel(memberCount, "player");
	return (
		<div className="flex items-center gap-3 rounded-2xl bg-tint px-3 py-2.5">
			<GroupAvatar chat={{ guild: null, name, picture }} />
			<div className="min-w-0 flex-1">
				<p className="truncate font-bold text-[15px]">{name}</p>
				<p className="line-clamp-2 text-muted-foreground text-sm">
					{by ? `${by.name} invited you` : "You are invited"} · {players}
				</p>
				<div className="mt-2 flex gap-2">
					<Button
						aria-label={`Accept the invite to ${name}`}
						busy={answer.isPending && answer.variables === "accept"}
						disabled={answer.isPending}
						onClick={accept}
						size="sm"
					>
						Accept
					</Button>
					<Button
						aria-label={`Decline the invite to ${name}`}
						busy={answer.isPending && answer.variables === "decline"}
						disabled={answer.isPending}
						onClick={() => answer.mutate("decline")}
						size="sm"
						variant="outline"
					>
						Decline
					</Button>
				</div>
			</div>
		</div>
	);
}
