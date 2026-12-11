// Activity posts, comments, likes, subscriptions, profile wall comments,
// blog posts and patch notes.
import { BlogPostModel, PostModel } from "@hype/db";

import type { Seeder } from "../context";
import { demoBanner, LOREM } from "../data";

const BLOGS = [
	{
		content:
			"## A new home\n\nAfter months of work the new titan.tf is live. Faster pages, a proper mobile app and a rebuilt casino.\n\n- New forum with polls and reactions\n- Trade offers with escrow\n- Titan+ keys checkout\n\nThanks for sticking with us!",
		patch: "4.0",
		title: "Welcome to the new titan.tf",
	},
	{
		content:
			"## Halloween event\n\nSpooky waves, haunted gifts and a limited Halloween Chest. Event runs for two weeks.\n\nCheck the **calendar** for raid nights.",
		patch: "4.1",
		title: "Scream Fortress is here",
	},
	{
		content:
			"## Patch 4.2\n\nBalance changes to Titanium Tank, new mission on mvm_ghost_town, and a lot of bug fixes. Full notes in the patch page.",
		patch: "4.2",
		title: "Patch 4.2: Harvest Moon",
	},
];

export async function seedSocial(s: Seeder): Promise<void> {
	const root = s.user("root");
	const admin = s.user("u01");

	// Blog + patch notes (staff).
	for (const [i, blog] of BLOGS.entries()) {
		await s.attempt(i === 1 ? admin : root, "POST", "/social/blog", {
			banner: s.asset(demoBanner(i)),
			content: blog.content,
			pinned: i === 2,
			title: blog.title,
			visible: true,
		});
		const doc = await BlogPostModel.findOne({ title: blog.title }).lean();
		await s.attempt(root, "POST", "/social/patches", {
			banner: s.asset(demoBanner(i + 3)),
			blogId: doc ? String(doc._id) : null,
			content: `### Changes\n\n- ${LOREM[i] ?? ""}\n- Fixed ${i + 3} crashes on wave transitions\n- Updated translations\n\n### Known issues\n\n- Scoreboard flickers on 4:3`,
			number: blog.patch,
			title: blog.title,
			visible: true,
		});
	}
	// A draft (hidden) blog post.
	await s.attempt(admin, "POST", "/social/blog", {
		content: "Work in progress — winter event plans.",
		title: "Winter plans (draft)",
		visible: false,
	});

	// Activity posts with comments, likes and subscriptions.
	for (let i = 0; i < 16; i += 1) {
		const author = s.players[(i * 3) % s.players.length];
		if (!author) {
			continue;
		}
		const content = `${LOREM[i % LOREM.length]}${i % 4 === 0 ? " :gg:" : ""}`;
		await s.attempt(
			author,
			"POST",
			"/social/posts",
			{ content },
			{ key: `post:${i}` }
		);
	}
	const posts = await PostModel.find({}).sort({ _id: 1 }).lean();
	for (const [i, post] of posts.entries()) {
		const id = String(post._id);
		for (let n = 0; n < i % 4; n += 1) {
			const u = s.players[(i + n * 5 + 1) % s.players.length];
			if (!u) {
				continue;
			}
			await s.attempt(
				u,
				"POST",
				`/social/posts/${id}/comments`,
				{
					content:
						["Nice!", "Same here", "GG", "Count me in", "lol"][n % 5] ?? "+1",
				},
				{ key: `post-comment:${i}:${n}` }
			);
		}
		for (let n = 0; n < 1 + (i % 5); n += 1) {
			const u = s.players[(i + n * 3 + 2) % s.players.length];
			if (u) {
				await s.attempt(u, "PUT", `/social/posts/${id}/like`, { liked: true });
			}
		}
		const sub = s.players[(i + 9) % s.players.length];
		if (sub) {
			await s.attempt(sub, "PUT", `/social/posts/${id}/subscription`, {
				subscribed: true,
			});
		}
	}

	// Profile wall comments.
	for (let i = 0; i < 12; i += 1) {
		const from = s.players[i % s.players.length];
		const to = s.players[(i * 5 + 3) % s.players.length];
		if (!(from && to) || from.key === to.key) {
			continue;
		}
		await s.attempt(from, "POST", `/social/profiles/${to.steamId}/comments`, {
			content:
				[
					"+rep great trader",
					"Thanks for the carry!",
					"GG last night",
					"Best medic NA",
				][i % 4] ?? "hi",
		});
	}
}
