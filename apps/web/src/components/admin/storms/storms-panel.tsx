"use client";

import type { StaffStorms } from "@hype/contracts/overcharge-storm";

import { QueryView } from "@/components/site/query-state";

import { StormHoursCard } from "./storm-hours-chart";
import { StormListCard } from "./storm-list";
import { StormSettingsForm } from "./storm-settings-form";
import { useStaffStorms } from "./use-staff-storms";

const SAMPLE_HOURS = Array.from({ length: 24 }, (_, hour) => ({
	hour,
	players: hour + 1,
	quiet: hour < 12,
}));

/** Layout only, never shown. */
const SAMPLE: StaffStorms = {
	hours: { weekday: SAMPLE_HOURS, weekend: SAMPLE_HOURS },
	now: "2026-12-25T00:00:00.000Z",
	settings: { enabled: true, gapMinutes: 30, minutes: 15, perDay: 4 },
	storms: [1, 2, 3, 4].map((n) => ({
		byStaff: false,
		endsAt: "2026-12-26T00:15:00.000Z",
		id: `ocs-20261226-${n}`,
		kind: "overcharge",
		startsAt: "2026-12-26T00:00:00.000Z",
		state: "upcoming",
	})),
};

/** `GET /api/admin/storms` and its changes (use-staff-storms.ts). */
export function StormsPanel() {
	const { data, error, isPending, refetch } = useStaffStorms();
	return (
		<QueryView
			data={data}
			error={error}
			errorTitle="Could not load the Storms"
			label="Loading the Storms"
			loading={isPending}
			onRetry={() => refetch()}
			sample={SAMPLE}
		>
			{({ hours, now, settings, storms }) => (
				<div className="space-y-6">
					<StormListCard settings={settings} storms={storms} />
					<StormSettingsForm settings={settings} />
					<StormHoursCard hours={hours} now={now} />
				</div>
			)}
		</QueryView>
	);
}
