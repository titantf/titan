"use client";

// "Test on a server" (titantf/titan#1490): saves the mission to the pool of
// one server, so staff can play it there. The mission still waits after it.
import type { MissionSubmissionDetail } from "@hype/contracts/mission-submissions";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@hype/ui/components/dialog";
import { Field, FieldLabel } from "@hype/ui/components/field";
import { OptionSelect } from "@hype/ui/components/option-select";
import { Spinner } from "@hype/ui/components/spinner";
import { ServerIcon } from "lucide-react";
import { useId, useState } from "react";

import { useFormErrors } from "@/hooks/use-form-errors";

import { useTest } from "./submission-queries";
import {
	mapState,
	type PoolResult,
	serversByMap,
	warningsOn,
} from "./submission-text";
import { WarningLines } from "./warning-lines";

export function TestDialog({
	detail,
	disabled,
	onDone,
}: {
	detail: MissionSubmissionDetail;
	disabled: boolean;
	onDone: (result: PoolResult) => void;
}) {
	const serverField = `${useId()}-server`;
	const [open, setOpen] = useState(false);
	const [serverId, setServerId] = useState("");
	const form = useFormErrors();
	const test = useTest(detail.id, (result) => {
		setOpen(false);
		onDone(result);
	});
	const options = serversByMap(detail.servers).map((server) => ({
		label: server.name,
		note: mapState(server.hasMap).label,
		value: server.id,
	}));

	return (
		<Dialog onOpenChange={setOpen} open={open}>
			<DialogTrigger
				render={
					<Button className="w-full" disabled={disabled} variant="outline" />
				}
			>
				<ServerIcon aria-hidden />
				Test on a server
			</DialogTrigger>
			<DialogContent>
				<form
					className="grid gap-4"
					noValidate
					onSubmit={form.onSubmit(
						() =>
							test.mutate({
								serverId,
								tier: detail.tier,
								version: detail.version,
							}),
						() => ({ [serverField]: serverId ? null : "Pick a server." })
					)}
				>
					<DialogHeader>
						<DialogTitle>Test on a server</DialogTitle>
						<DialogDescription>
							Saves version {detail.version} to the mission pool of one server.
							It can be played there from the next map change and stays in that
							pool until staff switch it off. A new version cannot be tested
							while other servers play an earlier one.
						</DialogDescription>
					</DialogHeader>
					<Field>
						<FieldLabel htmlFor={serverField}>Server</FieldLabel>
						<OptionSelect
							id={serverField}
							onValueChange={(next) => {
								setServerId(next);
								form.clear(serverField);
							}}
							options={options}
							placeholder="Pick a server"
							value={serverId}
							{...form.invalid(serverField)}
						/>
						{form.error(serverField)}
					</Field>
					<WarningLines
						lines={warningsOn(detail.servers, new Set([serverId]))}
					/>
					<DialogFooter>
						<Button
							onClick={() => setOpen(false)}
							type="button"
							variant="outline"
						>
							Cancel
						</Button>
						<Button busy={test.isPending} type="submit">
							{test.isPending ? <Spinner /> : null}
							Save for a test
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
