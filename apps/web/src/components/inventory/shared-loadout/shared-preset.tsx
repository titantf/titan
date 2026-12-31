"use client";

// The page of a whole shared preset (#2031): a loadout per class in one link.
// Any class can be looked at, worn or copied on its own, or all put on at
// once.

import type { SharedPreset as Shared } from "@hype/contracts/tf2-creations/index";
import { Button } from "@hype/ui/components/button";
import { useMutation } from "@tanstack/react-query";
import { Share2Icon, Trash2Icon } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";

import { ConfirmButton } from "@/components/core/confirm-button";
import { ClassPicker } from "@/components/tf2/class-picker";
import { classTitle } from "@/components/tf2/classes";
import { FilmIt } from "@/components/tf2/film-it";
import { loadoutErrorText } from "@/components/tf2/loadouts/loadout-errors";
import {
	payloadLoadout,
	presetHref,
} from "@/components/tf2/loadouts/loadout-payload";
import { OwnerChip } from "@/components/tf2/loadouts/owner-chip";
import { giveLink } from "@/components/tf2/loadouts/share-link";
import { useLoadoutTeam } from "@/components/tf2/use-loadout-team";
import { useMe } from "@/hooks/use-me";
import { createLoadout } from "@/lib/tf2/loadouts";
import { deleteSharedPreset } from "@/lib/tf2/presets";
import { toast } from "@/lib/toast";

import { SaveCopy, WearShared } from "./shared-actions";
import { SharedItems } from "./shared-items";
import { useSharedClass } from "./use-shared-class";

function StopSharing({ name, slug }: { name: string; slug: string }) {
	const router = useRouter();
	const remove = useMutation({
		mutationFn: () => deleteSharedPreset(slug),
		onError: (error) => toast.error(loadoutErrorText(error)),
		onSuccess: () => {
			toast.success("The link no longer opens");
			router.push("/loadout" as Route);
		},
	});
	return (
		<ConfirmButton
			busy={remove.isPending}
			confirmLabel="Stop sharing"
			description="Its link stops opening for everyone who has it. What you wear stays as it is."
			destructive
			label={`Stop sharing ${name}`}
			onConfirm={() => remove.mutate()}
			size="default"
			title={`Stop sharing ${name}?`}
			variant="ghost"
		>
			<Trash2Icon aria-hidden />
			Stop sharing
		</ConfirmButton>
	);
}

export function SharedPreset({
	preset: { name, owner, payload, slug },
}: {
	preset: Shared["Detail"];
}) {
	const { loadouts } = payload;
	const { data: me } = useMe();
	const [team, setTeam] = useLoadoutTeam();
	const filled = loadouts.map((loadout) => loadout.class);
	const path = presetHref(slug);
	const [cls, pick] = useSharedClass(path, filled);
	const mine = owner.id === me?.user.id;
	const shown = loadouts.find((loadout) => loadout.class === cls);
	const rows = loadouts.map((loadout) => ({ name, payload: loadout }));
	const backTo = `${path}?class=${cls}`;
	const title = classTitle(cls);

	const link = shown && { ...payloadLoadout(shown, name), team };

	return (
		<div className="space-y-5">
			<div className="flex min-w-0 flex-wrap items-center gap-2">
				{mine || owner.name === null ? null : (
					<>
						<span className="text-muted-foreground text-sm">Made by</span>
						<OwnerChip className="mr-auto" owner={owner} />
					</>
				)}
				{mine ? (
					<span className="mr-auto text-muted-foreground text-sm">
						You shared this preset.
					</span>
				) : null}
				{rows.length > 1 ? (
					<WearShared
						backTo={backTo}
						label={`Wear all ${rows.length} classes`}
						name={`all ${rows.length} classes`}
						rows={rows}
					/>
				) : null}
				<Button
					onClick={() => giveLink({ path, title: name })}
					variant="secondary"
				>
					<Share2Icon aria-hidden />
					Share
				</Button>
				{mine ? <StopSharing name={name} slug={slug} /> : null}
			</div>
			<ClassPicker at={cls} filled={filled} onPick={pick} />
			{link ? (
				<SharedItems key={cls} link={link} onTeam={setTeam}>
					<div className="flex flex-wrap gap-2">
						<WearShared
							backTo={backTo}
							label={rows.length > 1 ? `Wear on ${title}` : undefined}
							name={`${name} on ${title}`}
							rows={[{ name, payload: shown }]}
							variant={rows.length > 1 ? "secondary" : "default"}
						/>
						<SaveCopy
							backTo={backTo}
							onSave={(items) =>
								createLoadout({
									name,
									payload: items,
									visibility: "private",
								})
							}
							payload={shown}
						/>
						<FilmIt link={link} />
					</div>
				</SharedItems>
			) : (
				<p className="rounded-xl bg-muted/50 p-6 text-center text-muted-foreground text-sm">
					{title} has no items in this preset.
				</p>
			)}
		</div>
	);
}
