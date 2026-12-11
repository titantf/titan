"use client";

import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { useQuery } from "@tanstack/react-query";

import { QueryView } from "@/components/site/query-state";
import { api } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";

import { COUPONS_KEY } from "./staff-actions";

interface CouponRow {
	code: string;
	comments: string;
	expiresAt: string | null;
	id: string;
	kind: string;
	reward: string;
	uses: number;
	usesRemaining: number;
}

/** Layout only, never shown: a usual first screen of codes. */
const SAMPLE_COUPONS: { items: CouponRow[] } = {
	items: Array.from({ length: 6 }, (_, n) => ({
		code: "SPRING2026",
		comments: n % 2 === 0 ? "Spring sale promo" : "",
		expiresAt: "2026-01-01T00:00:00.000Z",
		id: `sample-${n}`,
		kind: "promo",
		reward: "500 credits",
		uses: 100,
		usesRemaining: 42,
	})),
};

/** Promo codes and purchased gift cards with their uses left. */
export function CouponsCard() {
	const coupons = useQuery({
		queryFn: () =>
			api.get<{ items: CouponRow[] }>("/api/commerce/admin/coupons"),
		queryKey: COUPONS_KEY,
	});
	return (
		<Card size="sm">
			<CardHeader>
				<CardTitle>Codes</CardTitle>
				<CardDescription>Promo codes and purchased gift cards.</CardDescription>
			</CardHeader>
			<CardContent>
				<QueryView
					data={coupons.data}
					empty={<p className="text-muted-foreground text-sm">No codes yet.</p>}
					error={coupons.error}
					errorTitle="Couldn't load codes"
					isEmpty={(page) => page.items.length === 0}
					label="Loading codes"
					loading={coupons.isPending}
					onRetry={() => coupons.refetch()}
					sample={SAMPLE_COUPONS}
				>
					{(page) => (
						<Table>
							<TableHeader>
								<TableRow>
									<TableHead>Code</TableHead>
									<TableHead>Kind</TableHead>
									<TableHead>Reward</TableHead>
									<TableHead>Uses left</TableHead>
									<TableHead>Expires</TableHead>
								</TableRow>
							</TableHeader>
							<TableBody>
								{page.items.map((c) => (
									<TableRow key={c.id}>
										<TableCell className="font-mono text-xs">
											{c.code}
											{c.comments ? (
												<span className="text-muted-foreground block font-sans">
													{c.comments}
												</span>
											) : null}
										</TableCell>
										<TableCell>{c.kind}</TableCell>
										<TableCell>{c.reward}</TableCell>
										<TableCell className="tabular-nums">
											{c.uses === 0 ? "∞" : `${c.usesRemaining}/${c.uses}`}
										</TableCell>
										<TableCell>
											{c.expiresAt ? formatDateTime(c.expiresAt) : "Never"}
										</TableCell>
									</TableRow>
								))}
							</TableBody>
						</Table>
					)}
				</QueryView>
			</CardContent>
		</Card>
	);
}
