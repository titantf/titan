"use client";

import type { GalleryAdminSubmission } from "@hype/contracts/gallery-submissions-schemas";
import { Button } from "@hype/ui/components/button";

import { Person } from "@/components/admin/kit/person";
import { StatusPill } from "@/components/admin/kit/status-pill";
import { ConfirmButton } from "@/components/core/confirm-button";
import { Num } from "@/components/core/num";
import { ReasonDialog } from "@/components/core/reason-dialog";

import { useSubmitBan } from "./queries";

/** Let a stopped player send in screenshots again (asks first). */
export function AllowButton({ id, name }: { id: string; name: string }) {
	const ban = useSubmitBan();
	return (
		<ConfirmButton
			busy={ban.isPending}
			confirmLabel="Let them submit"
			description="They can send in screenshots and videos again, up to the daily limit."
			onConfirm={() => ban.mutate({ reason: null, userId: id })}
			title={`Let ${name} submit again?`}
			variant="secondary"
		>
			Let them submit again
		</ConfirmButton>
	);
}

/** Who sent it, how their earlier ones went, and the stop button. */
export function Sender({
	uploader,
}: {
	uploader: GalleryAdminSubmission["uploader"];
}) {
	const ban = useSubmitBan();
	const { accepted, pending, rejected } = uploader.history;
	return (
		<div className="space-y-3">
			<div className="flex items-center justify-between gap-2">
				<Person
					avatar={uploader.avatar}
					id={uploader.id}
					name={uploader.name}
					steamId={uploader.steamId}
					sub={uploader.steamId}
				/>
				{uploader.banned ? (
					<StatusPill tone="bad">Can't submit</StatusPill>
				) : null}
			</div>
			<p className="text-muted-foreground text-xs tabular-nums">
				<Num value={accepted} /> accepted, <Num value={rejected} /> not
				accepted, <Num value={pending} /> waiting
			</p>
			{uploader.banned ? (
				<AllowButton id={uploader.id} name={uploader.name} />
			) : (
				<ReasonDialog
					confirmLabel="Stop submissions"
					description="They can't send in screenshots or videos until staff allow it again. They see your reason. The rest of their account is not affected."
					destructive
					onConfirm={(reason) =>
						ban.mutateAsync({ reason, userId: uploader.id })
					}
					title={`Stop ${uploader.name} from submitting?`}
					trigger={
						<Button
							busy={ban.isPending}
							size="sm"
							type="button"
							variant="secondary"
						/>
					}
				>
					Ban from submitting
				</ReasonDialog>
			)}
		</div>
	);
}
