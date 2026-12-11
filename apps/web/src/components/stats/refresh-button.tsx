"use client";

import { hasRole } from "@hype/auth/role-rank";
import { Button } from "@hype/ui/components/button";
import { Spinner } from "@hype/ui/components/spinner";
import { useMutation } from "@tanstack/react-query";
import { RefreshCwIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

/** Admin-only: regenerate the statistics snapshot now (legacy cron-key endpoint). */
export function RefreshStatisticsButton() {
	const { data: me } = useMe();
	const router = useRouter();
	const mutation = useMutation({
		mutationFn: () =>
			api.post<{ durationMs: number }>("/api/stats/statistics/refresh"),
		onError: (error) => toast.error(error.message),
		onSuccess: (r) => {
			toast.success(
				`Statistics regenerated in ${(r.durationMs / 1000).toFixed(1)} s`
			);
			router.refresh();
		},
	});
	if (!(me && hasRole(me.user.role, "admin"))) {
		return null;
	}
	return (
		<Button
			disabled={mutation.isPending}
			onClick={() => mutation.mutate()}
			size="sm"
			variant="outline"
		>
			{mutation.isPending ? <Spinner /> : <RefreshCwIcon />}
			Regenerate
		</Button>
	);
}
