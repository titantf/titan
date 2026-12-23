"use client";

import {
	MISSION_POOL_NAME_MAX,
	type MissionPool,
	type MissionPoolSummary,
} from "@hype/contracts/staff-mission-pools";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Field, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { OptionSelect } from "@hype/ui/components/option-select";
import { Spinner } from "@hype/ui/components/spinner";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { useFormErrors } from "@/hooks/use-form-errors";
import { api, errorMessage } from "@/lib/api-client";
import { countLabel } from "@/lib/format";
import { toast } from "@/lib/toast";

import { entriesToCopy } from "./mission-draft";
import {
	MISSION_POOLS_API,
	missionListQuery,
	missionPoolHref,
	missionPoolQuery,
	useKeepMissionPool,
} from "./mission-queries";

const NAME_ID = "new-mission-pool-name";
const COPY_ID = "new-mission-pool-copy";
const NOTHING = "none";

/** A new pool: empty, or with the missions another pool has now. */
export function CreateMissionPoolDialog({
	onOpenChange,
	open,
	pools,
}: {
	onOpenChange: (open: boolean) => void;
	open: boolean;
	pools: readonly MissionPoolSummary[];
}) {
	const router = useRouter();
	const queryClient = useQueryClient();
	const keep = useKeepMissionPool();
	const form = useFormErrors();
	const [name, setName] = useState("");
	const [copyOf, setCopyOf] = useState(NOTHING);
	const entriesOf = async (id: string) => {
		const [pool, missions] = await Promise.all([
			queryClient.fetchQuery(missionPoolQuery(id)),
			queryClient.fetchQuery(missionListQuery),
		]);
		return entriesToCopy(pool.entries, missions.items);
	};
	const create = useMutation({
		mutationFn: async () =>
			api.post<MissionPool>(MISSION_POOLS_API, {
				entries: copyOf === NOTHING ? [] : await entriesOf(copyOf),
				name: name.trim(),
			}),
		onError: (error) =>
			toast.error(errorMessage(error, "Could not create the pool")),
		onSuccess: (pool) => {
			keep(pool);
			toast.success(`Created ${pool.name}`);
			onOpenChange(false);
			router.push(missionPoolHref(pool.id));
		},
	});
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-lg">
				<form
					className="space-y-4"
					noValidate
					onSubmit={form.onSubmit(
						() => create.mutate(),
						() => ({ [NAME_ID]: name.trim() ? null : "Give the pool a name." })
					)}
				>
					<DialogHeader>
						<DialogTitle>New mission pool</DialogTitle>
						<DialogDescription>
							It changes nothing on the servers until it plays somewhere.
						</DialogDescription>
					</DialogHeader>
					<Field>
						<FieldLabel htmlFor={NAME_ID}>Name</FieldLabel>
						<Input
							autoComplete="off"
							id={NAME_ID}
							maxLength={MISSION_POOL_NAME_MAX}
							onChange={(e) => {
								setName(e.target.value);
								form.clear(NAME_ID);
							}}
							placeholder="Expert night"
							value={name}
							{...form.invalid(NAME_ID)}
						/>
						{form.error(NAME_ID)}
					</Field>
					{pools.length > 0 ? (
						<Field>
							<FieldLabel htmlFor={COPY_ID}>Start with</FieldLabel>
							<OptionSelect
								id={COPY_ID}
								onValueChange={setCopyOf}
								options={[
									{ label: "No missions", value: NOTHING },
									...pools.map((pool) => ({
										label: `A copy of ${pool.name}`,
										note: countLabel(pool.entryCount, "mission"),
										value: pool.id,
									})),
								]}
								value={copyOf}
							/>
						</Field>
					) : null}
					<DialogFooter>
						<Button
							onClick={() => onOpenChange(false)}
							type="button"
							variant="outline"
						>
							Cancel
						</Button>
						<Button disabled={create.isPending} type="submit">
							{create.isPending ? <Spinner /> : null}
							Create pool
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
