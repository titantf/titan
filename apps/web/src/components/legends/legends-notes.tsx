import { patchNotes, UPDATE_NAME } from "./legends-data";

/**
 * The update notes at the foot of the page, the way Valve closes a major
 * update: a plain list of every change, grouped, nothing dressed up.
 */
export function LegendsNotes({ festiveOpen }: { festiveOpen: boolean }) {
	return (
		<section
			aria-labelledby="rotl-notes-title"
			className="rotl-notes"
			id="notes"
		>
			<div className="rotl-notes-inner">
				<p className="rotl-chapter-kicker">The fine print</p>
				<h2 className="rotl-notes-title" id="rotl-notes-title">
					{UPDATE_NAME} update notes
				</h2>
				<div className="rotl-notes-grid">
					{patchNotes(festiveOpen).map((g) => (
						<div className="rotl-notes-group" key={g.title}>
							<h3 className="rotl-notes-group-title">{g.title}</h3>
							<ul className="rotl-notes-list">
								{g.items.map((item) => (
									<li key={item}>{item}</li>
								))}
							</ul>
						</div>
					))}
				</div>
			</div>
		</section>
	);
}
