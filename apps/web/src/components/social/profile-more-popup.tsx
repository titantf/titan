"use client";

// The menu of the "…" button in a profile header (profile-more-menu.tsx), a
// chunk of its own: the links that used to sit in the sidebar's status card
// and Featured Items card, copying the profile link, party and guild invites,
// thanking a helper (#178), Send trade offer (#1738), Report player (#2061)
// and Block / Unblock (#216). A drop menu, on phones a bottom sheet. It mounts open.
import type { FlairLoadout } from "@hype/contracts/flair-catalog";
import { isOwnPieceId } from "@hype/contracts/flair-piece-id";
import {
	BackpackIcon,
	FlagIcon,
	GiftIcon,
	HandHeartIcon,
	LibraryIcon,
	LinkIcon,
	PaletteIcon,
	PlugIcon,
	SwatchBookIcon,
	UsersIcon,
	UserXIcon,
} from "lucide-react";
import { useState } from "react";

import { ActionMenu, type MenuAction } from "@/components/core/action-menu";
import { ActionsButton } from "@/components/core/actions-button";
import { useSendInvite } from "@/components/guilds/use-send-invite";
import { ThankConfirm } from "@/components/helpers/thank-confirm";
import { useHelpers, useThankHelper } from "@/components/helpers/use-helpers";
import { announceJoin } from "@/components/servers/announce-join";
import {
	useCanInvite,
	useInviteToParty,
} from "@/components/servers/party/use-party";
import { SteamIcon } from "@/components/site/steam-sign-in-button";
import { useViewerSteamId } from "@/components/social/follow-queries";
import { ReportContentDialog } from "@/components/support/report-content-dialog";
import { profileTabHref } from "@/config/profile-pages";
import { reportPlayerHref } from "@/config/report-pages";
import { useInviteTag } from "@/hooks/use-my-guild";
import { steamConnectUrl } from "@/lib/steam-connect";
import { toast } from "@/lib/toast";

import { BlockConfirmDialog, useBlockAction } from "./block-menu";
import { steamProfileUrl } from "./profile-links";
import { useTradeOfferActions } from "./trade-offer-menu";

const when = (ok: boolean, action: MenuAction): MenuAction[] =>
	ok ? [action] : [];

/** Whether the player shows a nameplate, frame or name style they designed. */
const wearsOwnLook = (flair: FlairLoadout | null | undefined): boolean =>
	[flair?.frame, flair?.nameplate, flair?.nameStyle].some(isOwnPieceId);

export function ProfileMorePopup({
	designId,
	flair,
	name,
	serverIp,
	steamId,
}: {
	/** The player's own profile theme on show (#1783), which can be reported. */
	designId?: string;
	/** What the player wears: a look of their own can be reported (#1630). */
	flair?: FlairLoadout | null;
	name: string;
	/** The game the player is in (or was last in); empty when unknown. */
	serverIp: string;
	steamId: string;
}) {
	const [confirmBlock, setConfirmBlock] = useState(false);
	const [thanking, setThanking] = useState(false);
	const [reporting, setReporting] = useState(false);
	const [reportingLook, setReportingLook] = useState(false);
	const viewer = useViewerSteamId();
	const ownLook = wearsOwnLook(flair);
	const tag = useInviteTag();
	const invite = useSendInvite(tag ?? "");
	const canInvite = useCanInvite(steamId);
	const partyInvite = useInviteToParty();
	const thank = useThankHelper();
	const { data: helpers } = useHelpers({
		enabled: Boolean(viewer) && viewer !== steamId,
	});
	const canThank =
		viewer !== steamId &&
		helpers?.newcomer.can === true &&
		!helpers.thanks.some(({ player }) => player.steamId === steamId);
	const block = useBlockAction(steamId, name, () => setConfirmBlock(true));
	const tradeOffer = useTradeOfferActions(steamId);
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
				if (announceJoin()) {
					window.location.href = steamConnectUrl(serverIp);
				}
			},
		}),
		{
			href: profileTabHref(steamId, "inventory"),
			icon: <BackpackIcon />,
			id: "inventory",
			label: "Inventory",
		},
		{
			href: profileTabHref(steamId, "collection"),
			icon: <LibraryIcon />,
			id: "collection",
			label: "Collection",
		},
		...when(Boolean(viewer) && viewer !== steamId, {
			href: `/gifts?to=${steamId}`,
			icon: <GiftIcon />,
			id: "gift",
			label: "Send a gift",
		}),
		// Never on their own profile, nor on who is in their party (#2202).
		...when(canInvite, {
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
		// Newcomers only, once for each player (#178).
		...when(canThank, {
			disabled: thank.isPending,
			icon: <HandHeartIcon />,
			id: "thank-helper",
			label: "Thank for helping me",
			onSelect: () => setThanking(true),
		}),
		...tradeOffer,
		// Signed-in visitors, about a theme the player made (#1783).
		...when(Boolean(designId && viewer) && viewer !== steamId, {
			icon: <PaletteIcon />,
			id: "report-theme",
			label: "Report theme",
			onSelect: () => setReporting(true),
		}),
		// The same for a nameplate, avatar frame or name style of theirs (#1630).
		...when(ownLook && Boolean(viewer) && viewer !== steamId, {
			icon: <SwatchBookIcon />,
			id: "report-look",
			label: "Report design",
			onSelect: () => setReportingLook(true),
		}),
		// Signed out too: the form's page asks to sign in first (#2061).
		...when(viewer !== steamId, {
			href: reportPlayerHref(steamId),
			icon: <UserXIcon />,
			id: "report-player",
			label: "Report player",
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
			<ThankConfirm
				left={helpers?.newcomer.left ?? 0}
				name={name}
				onConfirm={() => thank.mutate({ name, steamId })}
				onOpenChange={setThanking}
				open={thanking}
			/>
			{designId ? (
				<ReportContentDialog
					onOpenChange={setReporting}
					open={reporting}
					targetId={designId}
					type="profile_theme"
				/>
			) : null}
			{ownLook ? (
				<ReportContentDialog
					onOpenChange={setReportingLook}
					open={reportingLook}
					targetId={steamId}
					type="profile_look"
				/>
			) : null}
		</>
	);
}
