"use client";

import type {
	BirthdayVoucherInput,
	BirthdayVoucherSettings,
} from "@hype/contracts/birthday-voucher";
import {
	BIRTHDAY_VOUCHER_LIMITS,
	BIRTHDAY_VOUCHER_WAIT_DAYS,
	birthdayVoucherMax,
} from "@hype/contracts/birthday-voucher-limits";
import {
	VOUCHER_KINDS,
	type VoucherKind,
} from "@hype/contracts/voucher-discount";
import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Switch } from "@hype/ui/components/switch";
import { Textarea } from "@hype/ui/components/textarea";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";

import { FilterChips } from "@/components/admin/kit/controls";
import { AmountPicker } from "@/components/admin/pickers/amount-picker";
import { MIN_REASON_LENGTH } from "@/components/core/reason-dialog";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { changedFields } from "@/lib/changed-fields";
import { toast } from "@/lib/toast";
import { formatViewerDateTime } from "@/lib/utc";

import { toastError } from "../use-api-error";
import { discountText } from "../voucher-text";
import { parseCents, parseWhole } from "./staff-fields";
import { KIND_LABEL, VALUE_PRESETS } from "./voucher-rules";

const PATH = "/api/commerce/admin/vouchers/birthday";
const KEY = ["commerce", "admin", "birthday-voucher"] as const;

/** The stored percent or cents as staff type it. */
function typedValue({ kind, value }: BirthdayVoucherSettings): string {
	if (kind === "percent") {
		return String(value);
	}
	return value % 100 === 0 ? String(value / 100) : (value / 100).toFixed(2);
}

const within = (value: number | undefined, max: number): value is number =>
	value !== undefined && value >= 1 && value <= max;

/** The form as typed. */
interface Draft {
	days: string;
	enabled: boolean;
	kind: VoucherKind;
	value: string;
}

function Editor({ data }: { data: BirthdayVoucherSettings }) {
	const queryClient = useQueryClient();
	const attempt = useAttemptKey();
	// Only what was typed: the rest follows what is saved.
	const [typed, setTyped] = useState<Partial<Draft>>({});
	const change = (patch: Partial<Draft>) =>
		setTyped((now) => ({ ...now, ...patch }));
	const { days, enabled, kind, value }: Draft = {
		days: String(data.validDays),
		enabled: data.enabled,
		kind: data.kind,
		value: typedValue(data),
		...typed,
	};
	const [reason, setReason] = useState("");
	const save = useMutation({
		mutationFn: (body: BirthdayVoucherInput) =>
			api.put<BirthdayVoucherSettings>(PATH, body, {
				idempotencyKey: attempt.keyFor(body),
			}),
		onError: (error) => {
			attempt.settle(error);
			toastError(error);
		},
		onSuccess: (res) => {
			attempt.reset();
			setReason("");
			setTyped({});
			queryClient.setQueryData(KEY, res);
			toast.success(
				res.enabled
					? "Saved. Birthdays from now on get this voucher."
					: "Saved. Birthdays get no voucher from now on."
			);
		},
	});
	const max = birthdayVoucherMax(kind);
	const submit = (e: FormEvent) => {
		e.preventDefault();
		const amount = kind === "percent" ? parseWhole(value) : parseCents(value);
		const validDays = parseWhole(days);
		if (!within(amount, max)) {
			toast.error(
				`Enter a discount. The most is ${discountText({ kind, value: max })}.`
			);
			return;
		}
		if (!within(validDays, BIRTHDAY_VOUCHER_LIMITS.validDays)) {
			toast.error(
				`Enter 1 to ${BIRTHDAY_VOUCHER_LIMITS.validDays} days for the voucher.`
			);
			return;
		}
		const changes = {
			...changedFields({ enabled, validDays }, data),
			...(kind === data.kind && amount === data.value
				? {}
				: { kind, value: amount }),
		};
		if (Object.keys(changes).length === 0) {
			toast.error("Nothing was changed.");
			return;
		}
		save.mutate({ ...changes, reason: reason.trim() });
	};
	return (
		<form className="space-y-5" onSubmit={submit}>
			<div className="flex items-start justify-between gap-4">
				<div className="grid min-w-0 gap-1">
					<FieldLabel htmlFor="birthday-voucher-on">Give the gift</FieldLabel>
					<FieldDescription>
						Off: nobody gets a new voucher. Vouchers already given keep working.
					</FieldDescription>
				</div>
				<Switch
					checked={enabled}
					id="birthday-voucher-on"
					onCheckedChange={(next) => change({ enabled: next })}
				/>
			</div>
			<fieldset>
				<legend className="mb-1.5 font-medium text-sm">Discount</legend>
				<FilterChips
					label="Discount"
					onChange={(next: VoucherKind) => change({ kind: next, value: "" })}
					options={VOUCHER_KINDS.map((k) => ({
						label: KIND_LABEL[k],
						value: k,
					}))}
					value={kind}
				/>
			</fieldset>
			<AmountPicker
				decimal={kind === "fixed"}
				key={kind}
				label={kind === "fixed" ? "Credits off" : "Percent off"}
				onChange={(next) => change({ kind, value: next })}
				prefix={kind === "fixed" ? "$" : undefined}
				presets={VALUE_PRESETS[kind]}
				value={value}
			/>
			<Field>
				<FieldLabel htmlFor="birthday-voucher-days">
					Works for (days)
				</FieldLabel>
				<Input
					className="max-w-36"
					id="birthday-voucher-days"
					inputMode="numeric"
					max={BIRTHDAY_VOUCHER_LIMITS.validDays}
					min={1}
					onChange={(e) => change({ days: e.target.value })}
					required
					step={1}
					type="number"
					value={days}
				/>
			</Field>
			<Field>
				<FieldLabel htmlFor="birthday-voucher-reason">Reason</FieldLabel>
				<Textarea
					id="birthday-voucher-reason"
					maxLength={500}
					minLength={MIN_REASON_LENGTH}
					onChange={(e) => setReason(e.target.value)}
					required
					value={reason}
				/>
				<FieldDescription>
					Stored in the staff audit log.{" "}
					{data.updatedAt
						? `Last changed ${formatViewerDateTime(data.updatedAt)}.`
						: "The default is in use."}
				</FieldDescription>
			</Field>
			<Button
				busy={save.isPending}
				disabled={reason.trim().length < MIN_REASON_LENGTH}
				type="submit"
			>
				Save birthday gift
			</Button>
		</form>
	);
}

/** Root: the voucher every player gets on their birthday, once a year (#222). */
export function BirthdayVoucherCard() {
	const query = useQuery({
		queryFn: () => api.get<BirthdayVoucherSettings>(PATH),
		queryKey: KEY,
	});
	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>Birthday gift from titan.tf</CardTitle>
				<CardDescription>
					A voucher for one cart that every player gets on their birthday, once
					a year. The account and the saved birthday must both be at least{" "}
					{BIRTHDAY_VOUCHER_WAIT_DAYS} days old.
				</CardDescription>
			</CardHeader>
			<CardContent>
				<QueryState
					empty={null}
					error={firstLoadError(query)}
					errorTitle="Couldn't load the birthday gift"
					isEmpty={false}
					loading={query.isPending}
					onRetry={query.refetch}
					skeleton={<SkeletonList className="h-16" count={3} />}
				>
					{query.data ? <Editor data={query.data} /> : null}
				</QueryState>
			</CardContent>
		</Card>
	);
}
