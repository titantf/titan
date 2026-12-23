/**
 * Work waiting for staff, by queue (GET /api/admin/queues). Shown as counts in
 * the staff console's sidebar and on its home page.
 */
export interface StaffQueues {
	/** Staff votes on bans still waiting for the viewer's vote. */
	banReviews: number;
	/** Community events waiting for review (a series counts once). */
	events: number;
	/**
	 * Screenshots sent in for the We Are Titan wall, waiting for a decision.
	 * Null while the server has no storage for them: the site then hides the
	 * staff page as well.
	 */
	gallerySubmissions: number | null;
	/** Help articles written by players, waiting for review. */
	helpArticles: number;
	/** Open map requests from players. */
	mapRequests: number;
	/** Mission Maker missions waiting for a decision. */
	missionSubmissions: number;
	/** Support tickets that are new or have a player reply staff has not answered. */
	tickets: number;
}

export type StaffQueueKey = keyof StaffQueues;
