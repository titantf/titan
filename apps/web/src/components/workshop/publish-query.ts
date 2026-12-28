import type { WorkshopPublishView } from "@hype/contracts/workshop-publish";

import { api } from "@/lib/api-client";

export const publishPath = (submissionId: string) =>
	`/api/workshop/submissions/${submissionId}/publish`;

/**
 * How far an accepted item is on its way to players (moderators). Read again
 * once its review `result` changes.
 */
export const publishQuery = (submissionId: string, result: string) => ({
	queryFn: () => api.get<WorkshopPublishView>(publishPath(submissionId)),
	queryKey: ["workshop", "publish", submissionId, result],
});
