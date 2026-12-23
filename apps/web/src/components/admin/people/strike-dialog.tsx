"use client";

import {
	STRIKE_LIMITS,
	type StrikeGivenResponse,
	type StrikeInput,
	type StrikesResponse,
	strikeCountText,
} from "@hype/contracts/strikes";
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
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation } from "@tanstack/react-query";
import { useId, useState } from "react";

import { SimpleSelect } from "@/components/admin/simple-select";
import { toastError } from "@/components/commerce/use-api-error";
import { useFormErrors } from "@/hooks/use-form-errors";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { toast } from "@/lib/toast";

import { STRIKE_BAN_LENGTHS, type StrikeBanLength } from "./strike-format";

const REASON = "strike-reason";

/** What this strike will do, said before it is given. */
function consequence(
	strikes: StrikesResponse,
	name: string,
	staff: boolean
): string {
	const count = strikeCountText(strikes.active + 1, strikes.limit);
	if (strikes.active + 1 < strikes.limit) {
		return `${count}: a warning. ${name} is told at once and sees the reason.`;
	}
	if (!strikes.autoBan) {
		return `${count}. The automatic ban is switched off, so ${name} is not banned by this.`;
	}
	return `${count}: ${name} is banned for good, on the site and every server${
		staff ? ", and loses all staff rights" : ""
	}. If your staff role covers only some servers, the permanent ban waits for staff with rights on every server.`;
}

function givenToast(res: StrikeGivenResponse, name: string): string {
	const count = strikeCountText(res.active, res.limit);
	if (res.banned) {
		return `${count} given. ${name} is banned for good.`;
	}
	return res.waiting
		? `${count} given. The permanent ban waits for staff with rights on every server.`
		: `${count} given.`;
}

/** Give a strike (mod+): reason, optional evidence, optional timed ban. */
export function StrikeDialog({
	name,
	onDone,
	staff,
	strikes,
	userId,
}: {
	name: string;
	onDone: () => void;
	/** The player has a staff role, which the last strike takes away. */
	staff: boolean;
	strikes: StrikesResponse;
	userId: string;
}) {
	const id = useId();
	const attempt = useAttemptKey();
	const [open, setOpen] = useState(false);
	const [reason, setReason] = useState("");
	const [evidence, setEvidence] = useState("");
	const [length, setLength] = useState<StrikeBanLength>("0");
	const form = useFormErrors();
	const last = strikes.active + 1 >= strikes.limit && strikes.autoBan;
	const give = useMutation({
		mutationFn: (body: StrikeInput) =>
			api.post<StrikeGivenResponse>(
				`/api/admin/users/${userId}/strikes`,
				body,
				{ idempotencyKey: attempt.keyFor(body) }
			),
		onError: (error) => {
			attempt.settle(error);
			toastError(error);
		},
		onSuccess: (res) => {
			attempt.reset();
			toast.success(givenToast(res, name));
			setReason("");
			setEvidence("");
			setLength("0");
			setOpen(false);
			onDone();
		},
	});
	const submit = () =>
		give.mutate({
			banMinutes: last ? undefined : Number(length) || undefined,
			evidence: evidence.trim() || undefined,
			reason: reason.trim(),
		});
	return (
		<Dialog onOpenChange={setOpen} open={open}>
			<DialogTrigger render={<Button size="sm" variant="outline" />}>
				Give a strike
			</DialogTrigger>
			<DialogContent className="sm:max-w-lg">
				<form
					className="grid gap-4"
					noValidate
					onSubmit={form.onSubmit(submit, () => ({
						[REASON]:
							reason.trim().length >= STRIKE_LIMITS.minReason
								? null
								: "Give a reason.",
					}))}
				>
					<DialogHeader>
						<DialogTitle>Give {name} a strike?</DialogTitle>
						<DialogDescription>
							{consequence(strikes, name, staff)}
						</DialogDescription>
					</DialogHeader>
					<Field>
						<FieldLabel htmlFor={REASON}>Reason</FieldLabel>
						<Textarea
							id={REASON}
							maxLength={STRIKE_LIMITS.maxReason}
							onChange={(e) => {
								setReason(e.target.value);
								form.clear(REASON);
							}}
							rows={3}
							value={reason}
							{...form.invalid(REASON)}
						/>
						{form.error(REASON) ?? (
							<FieldDescription>
								The player reads this. One incident is one strike.
							</FieldDescription>
						)}
					</Field>
					<Field>
						<FieldLabel htmlFor={`${id}-evidence`}>
							Evidence (optional)
						</FieldLabel>
						<Textarea
							id={`${id}-evidence`}
							maxLength={STRIKE_LIMITS.maxEvidence}
							onChange={(e) => setEvidence(e.target.value)}
							rows={2}
							value={evidence}
						/>
						<FieldDescription>
							Links to clips or screenshots, or a report number. Only staff see
							it.
						</FieldDescription>
					</Field>
					{last ? null : (
						<Field>
							<FieldLabel htmlFor={`${id}-ban`}>Timed ban</FieldLabel>
							<SimpleSelect
								id={`${id}-ban`}
								onChange={setLength}
								options={STRIKE_BAN_LENGTHS}
								value={length}
							/>
							<FieldDescription>
								On the site and every server, or only on the servers your staff
								role covers. Mutes are given in game.
							</FieldDescription>
						</Field>
					)}
					<DialogFooter>
						<Button
							onClick={() => setOpen(false)}
							type="button"
							variant="outline"
						>
							Cancel
						</Button>
						<Button
							disabled={give.isPending}
							type="submit"
							variant="destructive"
						>
							{give.isPending ? "Giving…" : "Give strike"}
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
