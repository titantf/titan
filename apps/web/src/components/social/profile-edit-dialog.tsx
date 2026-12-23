"use client";

import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import Link from "next/link";

import { SettingsSkeleton } from "@/components/core/setting-controls";
import { useSettings } from "@/components/core/use-settings";
import { PlusProfileSettings } from "@/components/loadout/plus-profile-card";
import { QueryError } from "@/components/site/query-state";

import { type ProfileDraft, ProfileForm } from "./profile-form";

interface EditProps {
	draft: ProfileDraft | null;
	onDraft: (draft: ProfileDraft | null) => void;
	onSaved: () => void;
}

/** The same two forms as Settings > General. */
function EditForms({ draft, onDraft, onSaved }: EditProps) {
	const { data, error, isPending, refetch } = useSettings();
	if (isPending) {
		return <SettingsSkeleton />;
	}
	if (!data) {
		return (
			<QueryError
				error={error}
				onRetry={() => refetch()}
				title="Couldn't load your profile"
			/>
		);
	}
	return (
		<>
			<ProfileForm
				data={data}
				draft={draft}
				onDraft={onDraft}
				onSaved={onSaved}
			/>
			<PlusProfileSettings data={data} onSaved={onSaved} />
		</>
	);
}

/** Your own profile's text and Titan+ look, edited on the profile (#1525). */
export function ProfileEditDialog({
	draft,
	onDraft,
	onOpenChange,
	onSaved,
	open,
}: EditProps & {
	onOpenChange: (open: boolean) => void;
	open: boolean;
}) {
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-2xl">
				<DialogHeader>
					<DialogTitle>Edit profile</DialogTitle>
					<DialogDescription>
						Your picture, featured stats and badges have their own buttons on
						your profile. The rest is in{" "}
						<Link href="/settings">your settings</Link>.
					</DialogDescription>
				</DialogHeader>
				<EditForms draft={draft} onDraft={onDraft} onSaved={onSaved} />
			</DialogContent>
		</Dialog>
	);
}
