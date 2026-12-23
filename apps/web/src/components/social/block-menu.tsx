"use client";

// Block / Unblock in a player's menus (#216): the profile's "…" menu and the
// right-click player menu. Blocking asks first; unblocking does not. The
// confirmation lives outside the menu, so it stays open after the menu shuts.
import { DropdownMenuItem } from "@hype/ui/components/dropdown-menu";
import { BanIcon, CircleSlashIcon } from "lucide-react";

import type { MenuAction } from "@/components/core/action-menu";
import { ConfirmDialog } from "@/components/core/confirm-button";
import { useViewerSteamId } from "@/components/social/follow-queries";

import { useBlockStatus, useSetBlock } from "./block-queries";

/** What a block does, said once for every confirmation. */
const BLOCK_EFFECT =
	"You stop seeing their posts, comments, forum threads and chat messages. They can no longer follow you, reply to you, mention you, send you gifts or trade offers. Follows between you are removed. You can unblock them any time in Settings → Privacy.";

/** The confirmation before a block; `open` is set by the menu's row. */
export function BlockConfirmDialog({
	name,
	onOpenChange,
	open,
	steamId,
}: {
	name?: string;
	onOpenChange: (open: boolean) => void;
	open: boolean;
	steamId: string;
}) {
	const setBlock = useSetBlock(steamId, name);
	return (
		<ConfirmDialog
			confirmLabel="Block"
			description={BLOCK_EFFECT}
			destructive
			onConfirm={() => setBlock.mutate(true)}
			onOpenChange={onOpenChange}
			open={open}
			title={`Block ${name ?? "this player"}?`}
		/>
	);
}

/**
 * The menu row's state: null when it is not offered (signed out, yourself),
 * else whether it unblocks, and the action to run. A block only asks
 * (`onBlock` opens the confirmation); an unblock happens at once.
 */
function useBlockRow(steamId: string, name: string | undefined) {
	const viewer = useViewerSteamId();
	const status = useBlockStatus(steamId);
	const setBlock = useSetBlock(steamId, name);
	if (!viewer || viewer === steamId) {
		return null;
	}
	return {
		blocked: Boolean(status.data?.blocked),
		// Held until the first answer, so a blocked player never shows "Block".
		disabled: !status.data || setBlock.isPending,
		unblock: () => setBlock.mutate(false),
	};
}

/** The row for an ActionMenu (the profile's "…" menu), or null. */
export function useBlockAction(
	steamId: string,
	name: string,
	onBlock: () => void
): MenuAction | null {
	const row = useBlockRow(steamId, name);
	if (!row) {
		return null;
	}
	return {
		destructive: !row.blocked,
		disabled: row.disabled,
		icon: row.blocked ? <CircleSlashIcon /> : <BanIcon />,
		id: "block",
		label: row.blocked ? `Unblock ${name}` : `Block ${name}`,
		onSelect: row.blocked ? row.unblock : onBlock,
		section: true,
	};
}

/** The row in a drop menu (the right-click player menu), or nothing. */
export function BlockMenuItem({
	onBlock,
	steamId,
}: {
	onBlock: () => void;
	steamId: string;
}) {
	const row = useBlockRow(steamId, undefined);
	if (!row) {
		return null;
	}
	return (
		<DropdownMenuItem
			disabled={row.disabled}
			onClick={row.blocked ? row.unblock : onBlock}
			variant={row.blocked ? "default" : "destructive"}
		>
			{row.blocked ? <CircleSlashIcon /> : <BanIcon />}
			{row.blocked ? "Unblock" : "Block"}
		</DropdownMenuItem>
	);
}
