"use client";

import { Badge } from "@hype/ui/components/badge";
import { Switch } from "@hype/ui/components/switch";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";
import { formatUtcDateTime } from "@/lib/utc";
import type { FactoryOptions } from "../types";
import { errorMessage } from "../utils";

import { OPTIONS_KEY } from "./shared";

export function PackList({ options }: { options: FactoryOptions }) {
	const queryClient = useQueryClient();
	const toggle = useMutation({
		mutationFn: ({ id, enabled }: { enabled: boolean; id: string }) =>
			api.patch(`/api/challenges/factory/sets/${id}`, { enabled }),
		onError: (error) => toast.error(errorMessage(error)),
		onSuccess: () => queryClient.invalidateQueries({ queryKey: OPTIONS_KEY }),
	});
	if (options.sets.length === 0) {
		return <p className="text-muted-foreground text-sm">No packs yet.</p>;
	}
	return (
		<ul className="divide-y rounded-lg border">
			{options.sets.map((s) => (
				<li className="flex items-center gap-3 px-3 py-2" key={s.id}>
					<div className="min-w-0 flex-1">
						<p className="truncate font-medium text-sm">
							{s.name}{" "}
							<span className="text-muted-foreground text-xs">
								{s.categoryName}
							</span>
						</p>
						<p className="text-muted-foreground text-xs">
							Unlocks {formatUtcDateTime(s.unlockAt)}
							{s.expiresAt
								? ` · expires ${formatUtcDateTime(s.expiresAt)}`
								: ""}
							{s.uses > 0 ? ` · ${s.usesRemaining}/${s.uses} uses left` : ""}
						</p>
					</div>
					{s.code ? (
						<Badge className="font-mono" variant="outline">
							{s.code}
						</Badge>
					) : null}
					{options.isRoot ? (
						<Switch
							aria-label={`Enable ${s.name}`}
							checked={s.enabled}
							disabled={toggle.isPending}
							onCheckedChange={(enabled) =>
								toggle.mutate({ enabled, id: s.id })
							}
						/>
					) : (
						<Badge variant={s.enabled ? "default" : "secondary"}>
							{s.enabled ? "Live" : "Disabled"}
						</Badge>
					)}
				</li>
			))}
		</ul>
	);
}
