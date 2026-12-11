"use client";

import { Button } from "@hype/ui/components/button";
import { useMutation } from "@tanstack/react-query";
import { CheckIcon, StarIcon, XIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ApiError, api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import type { RsvpResponse } from "./types";
import { RSVP_LABELS } from "./utils";

const OPTIONS: { icon: typeof CheckIcon; value: RsvpResponse }[] = [
	{ icon: CheckIcon, value: "yes" },
	{ icon: StarIcon, value: "maybe" },
	{ icon: XIcon, value: "no" },
];

const MESSAGES: Record<RsvpResponse, string> = {
	maybe: "You are interested in this event.",
	no: "You indicated you can't attend.",
	yes: "You are registered. You will receive notifications before the event starts.",
};

export function RsvpButtons({
	eventId,
	initial,
}: {
	eventId: string;
	initial: RsvpResponse | null;
}) {
	const router = useRouter();
	const [current, setCurrent] = useState(initial);
	const mutation = useMutation({
		mutationFn: (response: RsvpResponse | null) =>
			api.put<{ response: RsvpResponse | null }>(
				`/api/events/${eventId}/rsvp`,
				{ response }
			),
		onError: (error) =>
			toast.error(error instanceof ApiError ? error.message : "Failed to save"),
		onSuccess: (res) => {
			setCurrent(res.response);
			toast.success(
				res.response ? RSVP_LABELS[res.response] : "Response removed"
			);
			router.refresh();
		},
	});
	return (
		<div className="space-y-2">
			<div className="flex flex-wrap gap-1.5">
				{OPTIONS.map(({ icon: Icon, value }) => (
					<Button
						disabled={mutation.isPending}
						key={value}
						onClick={() => mutation.mutate(current === value ? null : value)}
						size="sm"
						variant={current === value ? "default" : "outline"}
					>
						<Icon /> {RSVP_LABELS[value]}
					</Button>
				))}
			</div>
			{current ? (
				<p className="text-muted-foreground text-xs">{MESSAGES[current]}</p>
			) : null}
		</div>
	);
}
