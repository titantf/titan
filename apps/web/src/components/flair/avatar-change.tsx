"use client";

// The avatar picker, opened where the player already is (#434, #1335): the
// Loadout's Avatar slot, their own picture on their profile and the Avatar row
// of their settings. The picker's open state is in the address
// (`?avatar=choose`), so Back closes it, and Forward and a reload open it
// again. Put it on a page once: each one opens on the same address.

import { cn } from "@hype/ui/lib/utils";
import { CameraIcon } from "lucide-react";
import dynamic from "next/dynamic";
import type { ReactNode } from "react";

import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { useDialogInAddress } from "@/components/core/use-dialog-in-address";
import { AVATAR_PICKER_PARAM, AVATAR_PICKER_VALUE } from "./look-slots";

const AvatarPicker = dynamic(
	() => import("./avatar-picker").then((m) => m.AvatarPicker),
	{ ssr: false }
);

interface Player {
	name: string;
	steamId: string;
}

/** The picker of the signed-in player; `children` draws what opens it. */
export function AvatarChange({
	children,
	name,
	steamId,
}: Player & { children: (open: () => void) => ReactNode }) {
	const [open, setOpen] = useDialogInAddress(
		AVATAR_PICKER_PARAM,
		AVATAR_PICKER_VALUE
	);
	const mounted = useOpenedOnce(open);
	return (
		<>
			{children(() => setOpen(true))}
			{mounted ? (
				<AvatarPicker
					name={name}
					onOpenChange={setOpen}
					open={open}
					steamId={steamId}
				/>
			) : null}
		</>
	);
}

/**
 * The player's own picture as a button that changes it, with a camera on its
 * edge, so a phone shows that it can be pressed too.
 */
export function AvatarChangePicture({
	badgeClassName,
	children,
	onClick,
}: {
	badgeClassName?: string;
	/** The picture. */
	children: ReactNode;
	onClick: () => void;
}) {
	return (
		<button
			aria-label="Change your avatar"
			className="group/avatar-change relative block rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
			onClick={onClick}
			title="Change your avatar"
			type="button"
		>
			{children}
			<span
				aria-hidden="true"
				className={cn(
					"absolute bottom-0 left-0 z-20 grid size-7 place-items-center rounded-full bg-foreground text-background ring-2 ring-background transition-transform group-hover/avatar-change:scale-110 motion-reduce:transition-none",
					badgeClassName
				)}
			>
				<CameraIcon className="size-3.5" />
			</span>
		</button>
	);
}

/** Your own picture on your profile: press it to change it there. */
export function ProfilePictureChange({
	children,
	name,
	steamId,
}: Player & {
	/** The picture. */
	children: ReactNode;
}) {
	return (
		<AvatarChange name={name} steamId={steamId}>
			{(open) => (
				<AvatarChangePicture badgeClassName="md:size-9" onClick={open}>
					{children}
				</AvatarChangePicture>
			)}
		</AvatarChange>
	);
}
