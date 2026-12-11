import type {
	StaffForumCategory,
	StaffForumCategoryList,
} from "@hype/contracts/staff-content";

const category = (
	id: string,
	name: string,
	description: string,
	threadCount: number
): StaffForumCategory => ({
	color: "7c8b9a",
	description,
	icon: "",
	id,
	legacyId: null,
	name,
	priority: Number(id),
	threadCount,
});

/** Layout only, never shown: the forum categories while they load. */
export const SAMPLE_CATEGORIES: StaffForumCategoryList = {
	items: [
		category("1", "General", "Anything about the servers and the site.", 412),
		category("2", "Trading", "Buying, selling and swapping items.", 287),
		category("3", "Maps", "Map requests, reviews and feedback.", 96),
		category(
			"4",
			"Bug reports",
			"Something broke? Tell us what and where.",
			141
		),
		category("5", "Suggestions", "Ideas for new features and changes.", 178),
		category("6", "Events", "Tournaments, raffles and community nights.", 54),
	],
};
