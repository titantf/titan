"use client";

import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import { Field, FieldDescription, FieldLabel } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { ApiError, api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

const LOOKUPS = [
	{ hint: "Legacy numeric profile id", id: "user-id", label: "User ID" },
	{
		hint: "Any format: STEAM_0:1:…, [U:1:…], 7656…",
		id: "steam-id",
		label: "Steam ID",
	},
	{
		hint: "Vanity profile URL or username",
		id: "custom-url",
		label: "Custom URL",
	},
] as const;

/** Legacy search forms (User ID / Steam ID / Custom URL) → /u/{steamId}. */
export function ProfileLookup() {
	const router = useRouter();
	const [values, setValues] = useState<Record<string, string>>({});
	const [busy, setBusy] = useState(false);

	const submit = async (event: FormEvent, id: string) => {
		event.preventDefault();
		const key = (values[id] ?? "").trim();
		if (!key) {
			return;
		}
		setBusy(true);
		try {
			const { steamId } = await api.get<{ steamId: string }>(
				"/api/social/profiles/resolve",
				{
					key,
				}
			);
			router.push(`/u/${steamId}` as Route);
		} catch (error) {
			toast.error(
				error instanceof ApiError && error.status === 404
					? "This profile does not exist."
					: "Lookup failed"
			);
		} finally {
			setBusy(false);
		}
	};

	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>Find a profile</CardTitle>
			</CardHeader>
			<CardContent className="space-y-4">
				{LOOKUPS.map((l) => (
					<form
						className="space-y-1.5"
						key={l.id}
						onSubmit={(e) => submit(e, l.id)}
					>
						<Field>
							<FieldLabel htmlFor={l.id}>{l.label}</FieldLabel>
							<div className="flex gap-2">
								<Input
									id={l.id}
									maxLength={64}
									onChange={(e) =>
										setValues((v) => ({ ...v, [l.id]: e.target.value }))
									}
									value={values[l.id] ?? ""}
								/>
								<Button
									aria-label={`Go: ${l.label}`}
									busy={busy}
									disabled={!(values[l.id] ?? "").trim()}
									type="submit"
									variant="outline"
								>
									Go
								</Button>
							</div>
							<FieldDescription>{l.hint}</FieldDescription>
						</Field>
					</form>
				))}
			</CardContent>
		</Card>
	);
}
