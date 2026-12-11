// Forum: categories (admin), threads with tags and polls, comments with
// replies, poll votes, likes, emote reactions, subscriptions, moderation.
import { EmoteModel, ForumCategoryModel, ForumThreadModel } from "@hype/db";
import type { Seeder } from "../context";
import { rng } from "../context";
import { FORUM_CATEGORIES, LOREM, THREAD_TITLES } from "../data";

export async function seedForum(s: Seeder): Promise<void> {
	const r = rng("forum");
	const admin = s.user("u01");
	for (const category of FORUM_CATEGORIES) {
		await s.attempt(admin, "POST", "/forum/categories", category);
	}
	const categories = await ForumCategoryModel.find({}).lean();
	const cat = (name: string) =>
		String(categories.find((c) => c.name === name)?._id ?? "");
	const emotes = await EmoteModel.find({}).limit(6).lean();

	const threads: { id: string; title: string }[] = [];
	for (const [i, title] of THREAD_TITLES.entries()) {
		// u06 (the e2e "user") owns "Rate my loadout".
		let author = s.players[(i * 5) % s.players.length] ?? admin;
		if (i < 2) {
			author = s.user("root");
		} else if (i === 3) {
			author = s.user("u06");
		}
		const category =
			i < 2
				? cat("Announcements")
				: (categories[1 + (i % (categories.length - 1))]?._id ?? "");
		const withPoll = i === 3 || i === 6 || i === 10;
		await s.attempt(author, "POST", "/forum/threads", {
			message: `${LOREM[i % LOREM.length]}\n\n${LOREM[(i + 3) % LOREM.length]}\n\n**What do you think?**`,
			pinned: i === 0,
			poll: withPoll
				? {
						length: i === 10 ? 0 : 7 * 86_400,
						options:
							i === 3
								? ["Love it", "It's fine", "Change it"]
								: ["Yes", "No", "Only on weekends"],
						question:
							i === 3 ? "How does this loadout look?" : "Should we do it?",
					}
				: null,
			tagIds: category ? [String(category)] : [],
			title,
		});
		const doc = await ForumThreadModel.findOne({ title })
			.sort({ _id: -1 })
			.lean();
		if (doc) {
			threads.push({ id: String(doc._id), title });
		}
	}

	// Comments (some replies), likes, reactions, subscriptions, poll votes.
	for (const [i, thread] of threads.entries()) {
		const count = i % 4 === 0 ? 6 : r.int(1, 4);
		let firstCommentId: string | null = null;
		for (let n = 0; n < count; n += 1) {
			const u = s.players[(i * 3 + n * 7) % s.players.length];
			if (!u) {
				continue;
			}
			const res: { id?: string; comment?: { id?: string } } | null =
				await s.attempt<{ id?: string; comment?: { id?: string } }>(
					u,
					"POST",
					`/forum/threads/${thread.id}/comments`,
					{
						content:
							n === 2 && emotes[0]
								? `${LOREM[(i + n) % LOREM.length]} :${emotes[0].name}:`
								: (LOREM[(i + n) % LOREM.length] ?? "+1"),
						replyTo: n === 1 ? firstCommentId : null,
					},
					{ key: `forum-comment:${i}:${n}` }
				);
			const cid: string | null = res?.id ?? res?.comment?.id ?? null;
			if (n === 0) {
				firstCommentId = cid;
			}
			if (cid && n % 2 === 0) {
				const liker = s.players[(i + n + 11) % s.players.length];
				if (liker && liker.key !== u.key) {
					await s.attempt(liker, "PUT", `/forum/comments/${cid}/like`, {
						liked: true,
					});
				}
			}
		}
		for (const [n, emote] of emotes.slice(0, 1 + (i % 3)).entries()) {
			const u = s.players[(i + n * 4) % s.players.length];
			if (u) {
				await s.attempt(u, "PUT", `/forum/threads/${thread.id}/reactions`, {
					emoteId: String(emote._id),
					reacted: true,
				});
			}
		}
		const sub = s.players[(i + 2) % s.players.length];
		if (sub) {
			await s.attempt(sub, "PUT", `/forum/threads/${thread.id}/subscription`, {
				subscribed: true,
			});
		}
		await s.attempt(
			s.players[i % s.players.length] ?? null,
			"POST",
			`/forum/threads/${thread.id}/view`
		);
	}
	for (const thread of threads) {
		const detail = await s.call<{
			poll?: { options?: { id: string }[] } | null;
			thread?: { poll?: { options?: { id: string }[] } };
		}>(null, "GET", `/forum/threads/${thread.id}`);
		const options = detail.poll?.options ?? detail.thread?.poll?.options ?? [];
		if (options.length === 0) {
			continue;
		}
		for (const [n, u] of s.players.slice(0, 14).entries()) {
			const option = options[n % options.length];
			if (option) {
				await s.attempt(u, "POST", `/forum/threads/${thread.id}/poll/vote`, {
					optionId: option.id,
				});
			}
		}
	}
	// Moderation: lock one heated thread.
	const heated = threads.find((t) => t.title.startsWith("Giveaway etiquette"));
	if (heated) {
		await s.attempt(admin, "PATCH", `/forum/threads/${heated.id}/moderation`, {
			locked: true,
		});
	}
}
