import { ArrowRightIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { OpenSection } from "@/components/core/open-section";

import { MORE, MORE_GROUPS } from "./legends-more-data";

/**
 * "And so much more": everything else that is new in this update, one tile
 * per page, in four groups. A tile shows only while its section is open, so
 * none leads to a page a switch holds off.
 */
export function LegendsMore() {
	return (
		<section aria-labelledby="rotl-more-title" className="rotl-more" id="more">
			<div className="rotl-more-inner">
				<p className="rotl-chapter-kicker">Also new</p>
				<h2 className="rotl-band-title" id="rotl-more-title">
					And so much <mark className="rotl-tag">more</mark>
				</h2>
				{MORE_GROUPS.map((g) => (
					<div className="rotl-more-group" key={g.id}>
						<h3 className="rotl-more-group-title" id={`rotl-more-${g.id}`}>
							{g.title}
						</h3>
						<ul
							aria-labelledby={`rotl-more-${g.id}`}
							className="rotl-more-grid"
						>
							{MORE.filter((m) => m.group === g.id).map((m) => (
								<OpenSection href={m.href} key={m.href}>
									<li>
										<Link className="rotl-more-tile" href={m.href as Route}>
											<span className="rotl-more-name">
												{m.name}
												<ArrowRightIcon
													aria-hidden="true"
													className="rotl-more-arrow size-4"
												/>
											</span>
											<span className="rotl-more-line">{m.line}</span>
										</Link>
									</li>
								</OpenSection>
							))}
						</ul>
					</div>
				))}
			</div>
		</section>
	);
}
