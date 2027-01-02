"use client";

import { Button } from "@hype/ui/components/button";
import { Checkbox } from "@hype/ui/components/checkbox";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { DateField } from "@/components/core/date-field";
import { MIN_REASON_LENGTH } from "@/components/core/reason-dialog";
import { useFormErrors } from "@/hooks/use-form-errors";
import { ApiError, api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { formatViewerDateTime } from "@/lib/utc";

import type { AdminCoupon } from "./exchange/types";
import { toastError } from "./use-api-error";

const IDS = {
	expires: "coupon-expires",
	reason: "coupon-reason",
	uses: "coupon-uses",
} as const;
const WHOLE = /^\d+$/;

/** ISO date-time to the value of an `<input type="datetime-local">` (local time). */
function toLocalInput(iso: string | null): string {
	if (!iso) {
		return "";
	}
	const d = new Date(iso);
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Root only: change how many uses a code has left and when it expires. The
 * staff log keeps the values before and after together with the reason.
 */
export function CouponEditDialog({
	coupon,
	onClose,
}: {
	coupon: AdminCoupon | null;
	onClose: () => void;
}) {
	const queryClient = useQueryClient();
	const form = useFormErrors();
	const [uses, setUses] = useState("");
	const [expires, setExpires] = useState("");
	const [never, setNever] = useState(false);
	const [reason, setReason] = useState("");
	useEffect(() => {
		setUses(coupon ? String(coupon.usesRemaining) : "");
		setExpires(toLocalInput(coupon?.expiresAt ?? null));
		setNever(coupon ? coupon.expiresAt === null : false);
		setReason("");
	}, [coupon]);

	const unlimited = coupon?.uses === 0;
	const expiresIso = never || !expires ? null : new Date(expires).toISOString();
	const usesChanged =
		!unlimited &&
		coupon !== null &&
		uses.trim() !== String(coupon.usesRemaining);
	const expiryChanged =
		coupon !== null &&
		(expiresIso === null
			? coupon.expiresAt !== null
			: toLocalInput(coupon.expiresAt) !== expires);

	const refresh = () =>
		queryClient.invalidateQueries({
			queryKey: ["commerce", "admin", "coupons"],
		});
	const save = useMutation({
		mutationFn: () =>
			api.patch(`/api/commerce/admin/coupons/${coupon?.id}`, {
				...(expiryChanged ? { expiresAt: expiresIso } : {}),
				reason: reason.trim(),
				...(usesChanged
					? {
							seenUsesRemaining: coupon?.usesRemaining,
							usesRemaining: Number(uses),
						}
					: {}),
			}),
		onError: (e) => {
			toastError(e);
			if (e instanceof ApiError && e.code === "COUPON_CHANGED") {
				// The number in this form is old: the list gets the new one.
				onClose();
				refresh();
			}
		},
		onSuccess: async () => {
			toast.success(`${coupon?.code ?? "Code"} updated`);
			onClose();
			await refresh();
		},
	});

	const validate = () => ({
		[IDS.expires]:
			!never && expires === "" ? "Pick a date, or tick Never expires." : null,
		[IDS.reason]:
			reason.trim().length >= MIN_REASON_LENGTH
				? null
				: "Give a reason for the audit log.",
		[IDS.uses]:
			unlimited || WHOLE.test(uses.trim())
				? null
				: "Enter a whole number, 0 or more.",
	});

	return (
		<Dialog
			onOpenChange={(open) => {
				if (!open) {
					onClose();
				}
			}}
			open={coupon !== null}
		>
			<DialogContent>
				<form
					className="space-y-4"
					noValidate
					onSubmit={form.onSubmit(() => {
						if (!(usesChanged || expiryChanged)) {
							toast.info("Nothing was changed.");
							return;
						}
						save.mutate();
					}, validate)}
				>
					<DialogHeader>
						<DialogTitle>Edit {coupon?.code}</DialogTitle>
						<DialogDescription>
							Reward: {coupon?.reward}. Raising the uses left or moving the
							expiry can make a spent code pay out again. The change is logged
							with the old and the new values.
						</DialogDescription>
					</DialogHeader>
					<div className="space-y-1.5">
						<Label htmlFor={IDS.uses}>Uses left</Label>
						<Input
							disabled={unlimited}
							id={IDS.uses}
							inputMode="numeric"
							onChange={(e) => {
								setUses(e.target.value);
								form.clear(IDS.uses);
							}}
							value={unlimited ? "" : uses}
							{...form.invalid(IDS.uses)}
						/>
						{form.error(IDS.uses)}
						<p className="text-muted-foreground text-xs">
							{unlimited
								? "This code has unlimited uses. Disable it to stop it."
								: `Now ${coupon?.usesRemaining} of ${coupon?.uses}.`}
						</p>
					</div>
					<div className="space-y-1.5">
						<Label htmlFor={IDS.expires}>Expires (your local time)</Label>
						<DateField
							disabled={never}
							id={IDS.expires}
							kind="datetime"
							onChange={(typed) => {
								setExpires(typed);
								form.clear(IDS.expires);
							}}
							value={never ? "" : expires}
							{...form.invalid(IDS.expires)}
						/>
						{form.error(IDS.expires)}
						<div className="flex items-center gap-2">
							<Checkbox
								checked={never}
								id="coupon-never"
								onCheckedChange={(checked) => {
									setNever(checked === true);
									form.clear(IDS.expires);
								}}
							/>
							<Label className="font-normal" htmlFor="coupon-never">
								Never expires
							</Label>
						</div>
						<p className="text-muted-foreground text-xs">
							Now:{" "}
							{coupon?.expiresAt
								? formatViewerDateTime(coupon.expiresAt)
								: "never"}
							.
						</p>
					</div>
					<div className="space-y-1.5">
						<Label htmlFor={IDS.reason}>Reason</Label>
						<Textarea
							id={IDS.reason}
							maxLength={500}
							onChange={(e) => {
								setReason(e.target.value);
								form.clear(IDS.reason);
							}}
							rows={2}
							value={reason}
							{...form.invalid(IDS.reason)}
						/>
						{form.error(IDS.reason)}
					</div>
					<DialogFooter>
						<Button onClick={onClose} type="button" variant="outline">
							Cancel
						</Button>
						<Button busy={save.isPending} type="submit">
							Save changes
						</Button>
					</DialogFooter>
				</form>
			</DialogContent>
		</Dialog>
	);
}
