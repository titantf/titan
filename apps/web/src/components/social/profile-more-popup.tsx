"use client";

// The menu of the "…" button in a profile header (profile-more-menu.tsx), a
// chunk of its own: the links that used to sit in the sidebar's status card
// and Featured Items card, copying the profile link, party and guild invites
// and Block / Unblock (#216). A drop menu, on phones a bottom sheet. It mounts
// open.
import {
	BackpackIcon,
	FlagIcon,
	LibraryIcon,
	LinkIcon,
	PlugIcon,
	UsersIcon,
} from "lucide-react";
import { useState } from "react";

import {
	useMyParty,
	useSendPartyInvite,
} from "@/components/chat/use-party-invite";
import { ActionMenu, type MenuAction } from "@/components/core/action-menu";
import { ActionsButton } from "@/components/core/actions-button";
import { useSendInvite } from "@/components/guilds/use-send-invite";
import { SteamIcon } from "@/components/site/steam-sign-in-button";
import { useViewerSteamId } from "@/components/social/follow-queries";
import { useInviteTag } from "@/hooks/use-my-guild";
import { steamConnectUrl } from "@/lib/steam-connect";
import { toast } from "@/lib/toast";

import { BlockConfirmDialog, useBlockAction } from "./block-menu";
import { steamProfileUrl } from "./profile-links";

const when = (ok: boolean, action: MenuAction): MenuAction[] =>
	ok ? [action] : [];

export function ProfileMorePopup({
	name,
	serverIp,
	steamId,
}: {
	name: string;
	/** The game the player is in (or was last in); empty when unknown. */
	serverIp: string;
	steamId: string;
}) {
	const [confirmBlock, setConfirmBlock] = useState(false);
	const viewer = useViewerSteamId();
	const tag = useInviteTag();
	const invite = useSendInvite(tag ?? "");
	const party = useMyParty();
	const partyInvite = useSendPartyInvite();
	const block = useBlockAction(steamId, name, () => setConfirmBlock(true));
	const copyLink = async () => {
		try {
			await navigator.clipboard.writeText(
				`${window.location.origin}/u/${steamId}`
			);
			toast.success("Link copied");
		} catch {
			toast.error("Could not copy the link");
		}
	};
	const actions: MenuAction[] = [
		{
			icon: <LinkIcon />,
			id: "copy",
			label: "Copy profile link",
			onSelect: copyLink,
		},
		{
			icon: <SteamIcon className="size-4" />,
			id: "steam",
			label: "Steam profile",
			onSelect: () =>
				window.open(steamProfileUrl(steamId), "_blank", "noopener,noreferrer"),
		},
		...when(Boolean(serverIp), {
			icon: <PlugIcon />,
			id: "join",
			label: `Join ${name}'s game`,
			onSelect: () => {
				window.location.href = steamConnectUrl(serverIp);
			},
		}),
		{
			href: `/inventory/${steamId}`,
			icon: <BackpackIcon />,
			id: "inventory",
			label: "Inventory",
		},
		{
			href: `/collection/${steamId}`,
			icon: <LibraryIcon />,
			id: "collection",
			label: "Collection",
		},
		// While the viewer has a party on the board, never on their own profile.
		...when(Boolean(party) && viewer !== steamId, {
			disabled: partyInvite.isPending,
			icon: <UsersIcon />,
			id: "party-invite",
			label: "Invite to party",
			onSelect: () => partyInvite.mutate({ name, steamId }),
		}),
		// Guild officers and owners, never on their own profile.
		...when(Boolean(tag) && viewer !== steamId, {
			disabled: invite.isPending,
			icon: <FlagIcon />,
			id: "invite",
			label: "Invite to guild",
			onSelect: () => invite.mutate({ name, steamId }),
		}),
		...(block ? [block] : []),
	];
	return (
		<>
			<ActionMenu
				actions={actions}
				className="w-52"
				title={name}
				trigger={
					<ActionsButton
						label={`More for ${name}`}
						size="icon-sm"
						variant="outline"
					/>
				}
			/>
			<BlockConfirmDialog
				name={name}
				onOpenChange={setConfirmBlock}
				open={confirmBlock}
				steamId={steamId}
			/>
		</>
	);
}
