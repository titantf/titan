"use client";

import { Button } from "@hype/ui/components/button";
import { PencilIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { useDialogInAddress } from "@/components/core/use-dialog-in-address";

import type { ProfileDraft } from "./profile-form";

const ProfileEditDialog = dynamic(
	() => import("./profile-edit-dialog").then((m) => m.ProfileEditDialog),
	{ ssr: false }
);

/**
 * "Edit profile" on your own profile: opens the forms there (#1525), with
 * `?edit=profile` in the address. It keeps what was typed when the dialog
 * closes by accident.
 */
export function ProfileEdit() {
	const router = useRouter();
	const [open, setOpen] = useDialogInAddress("edit", "profile");
	const mounted = useOpenedOnce(open);
	const [draft, setDraft] = useState<ProfileDraft | null>(null);
	/** Saved, but the profile behind the dialog still shows the old text. */
	const [stale, setStale] = useState(false);

	// The profile is drawn on the server. Only once the dialog has left the
	// address: Next drops a refresh that a step back overtakes.
	useEffect(() => {
		if (!open && stale) {
			setStale(false);
			router.refresh();
		}
	}, [open, router, stale]);

	return (
		<>
			<Button
				aria-haspopup="dialog"
				onClick={() => setOpen(true)}
				size="sm"
				variant="outline"
			>
				<PencilIcon /> Edit profile
			</Button>
			{mounted ? (
				<ProfileEditDialog
					draft={draft}
					onDraft={setDraft}
					onOpenChange={setOpen}
					onSaved={() => setStale(true)}
					open={open}
				/>
			) : null}
		</>
	);
}
