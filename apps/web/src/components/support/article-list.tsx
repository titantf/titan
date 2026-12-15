import type { ArticleCard } from "@hype/contracts/support";
import { Badge } from "@hype/ui/components/badge";
import { EyeIcon, FileTextIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { Num } from "@/components/core/num";
import { RelativeTime } from "@/components/site/relative-time";
import { ArticleStatusBadge } from "./status-badge";

/** Article cards (help_topics.php rows). */
export function ArticleList({
	articles,
	showCategory = false,
}: {
	articles: ArticleCard[];
	showCategory?: boolean;
}) {
	return (
		<ul className="grid gap-2">
			{articles.map((a) => (
				<li key={a.id}>
					<Link
						className="flex gap-3 rounded-xl bg-card p-4 transition-colors hover:bg-muted"
						href={`/help/article/${a.number}` as Route}
					>
						<FileTextIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
						<div className="min-w-0 flex-1 space-y-1">
							<div className="flex flex-wrap items-center gap-2">
								<span className="font-medium">{a.title}</span>
								{showCategory ? (
									<Badge className="font-normal" variant="secondary">
										{a.category.name}
									</Badge>
								) : null}
								{a.status === "published" ? null : (
									<ArticleStatusBadge status={a.status} />
								)}
							</div>
							{a.excerpt ? (
								<p className="line-clamp-2 text-muted-foreground text-sm">
									{a.excerpt}
								</p>
							) : null}
							<div className="flex items-center gap-3 text-muted-foreground text-xs">
								<span>
									Updated <RelativeTime date={a.editedAt} />
								</span>
								<span className="inline-flex items-center gap-1">
									<EyeIcon className="size-3" /> <Num value={a.views} />
								</span>
							</div>
						</div>
					</Link>
				</li>
			))}
		</ul>
	);
}
