// titan-hud: pure text logic with no game state: level progression, ranks,
// the AFK line, the level bar, the spectator block and the right panel
// composition. Included by titan-hud.sp before globals.sp, and by
// tests/test-titan-hud.sp, which runs these functions inside SourceMod
// (`bun run game:test:sm`). Needs <sourcemod> first.

#define PANEL_MAX_TEXT   512
#define PANEL_MAX_OWNER  32
#define ORDER_SPECTATORS 150     // legacy order: after contracts/faucets/reanimators, before challenges

enum struct PanelLine
{
	int order;
	char owner[PANEL_MAX_OWNER];
	char text[PANEL_MAX_TEXT];
}

/** Legacy FormatProgression: XP inside the current level and the level span. */
void Hud_Progression(int score, int &current, int &span)
{
	if (score <= 25000)
	{
		span = 1000;
		current = score - (score / span) * span;
	}
	else
	{
		span = 20000;
		current = score - 25000 - ((score - 25000) / span) * span;
	}
}

void Hud_AppendRank(char[] out, int maxlen, const char[] rank)
{
	if (out[0] == '\0')
	{
		strcopy(out, maxlen, rank);
	}
	else
	{
		Format(out, maxlen, "%s, %s", out, rank);
	}
}

/** Legacy Client_TargetHud_FormatAFK text for `idle` seconds. */
void Hud_FormatIdle(int idle, char[] out, int maxlen)
{
	if (idle > 3660)
	{
		float hours = idle / 3600.0;
		float mins = (idle % 3600) / 60.0;
		Format(out, maxlen, "AFK for %.0f hour%s %.0f min%s", hours, hours >= 2.0 ? "s" : "", mins, mins >= 2.0 ? "s" : "");
	}
	else if (idle > 60)
	{
		Format(out, maxlen, "AFK for %.0f mins", idle / 60.0);
	}
	else
	{
		Format(out, maxlen, "AFK for %d secs", idle);
	}
}

/** "<current> " then ten cells, filled up to `part` percent. */
void Level_FormatBar(const char[] currentText, float part, char[] bar, int maxlen)
{
	Format(bar, maxlen, "%s ", currentText);
	for (int i = 0; i < 100; i += 10)
	{
		StrCat(bar, maxlen, float(i) <= part ? "▬" : "  ");
	}
}

/**
 * The spectator block of the panel: `count` spectators with their `names`
 * (one per line), of the client (alive) or of its spectate target. Setting
 * `spectators` mode 2 shows the count only.
 */
void Panel_FormatSpectators(int count, const char[] names, bool alive, int mode, char[] out, int maxlen)
{
	out[0] = '\0';
	if (count == 0)
	{
		return;
	}
	if (alive)
	{
		if (mode == 2)
		{
			Format(out, maxlen, "%d %s \n", count, count > 1 ? "Spectators" : "Spectator");
		}
		else
		{
			Format(out, maxlen, "%d %s\n%s \n", count, count > 1 ? "Spectators" : "Spectator", names);
		}
	}
	else if (mode == 2)
	{
		Format(out, maxlen, "%d Spectating \n", count);
	}
	else
	{
		Format(out, maxlen, "%d Spectating\n%s \n", count, names);
	}
}

int Panel_Find(ArrayList lines, const char[] owner, int order)
{
	PanelLine line;
	for (int i = 0; i < lines.Length; i++)
	{
		lines.GetArray(i, line, sizeof(line));
		if (line.order == order && StrEqual(line.owner, owner))
		{
			return i;
		}
	}
	return -1;
}

int Panel_Compare(int index1, int index2, Handle array, Handle hndl)
{
	ArrayList lines = view_as<ArrayList>(array);
	PanelLine a, b;
	lines.GetArray(index1, a, sizeof(a));
	lines.GetArray(index2, b, sizeof(b));
	if (a.order != b.order)
	{
		return a.order < b.order ? -1 : 1;
	}
	return strcmp(a.owner, b.owner);
}

/**
 * Append the panel lines ordered by (order, owner) to `text`, with the
 * spectator block before the first line ordered after ORDER_SPECTATORS (or
 * last). `lines` may be null.
 */
void Panel_AppendLines(ArrayList lines, const char[] spectators, char[] text, int maxlen)
{
	bool spectatorsDrawn = spectators[0] == '\0';
	if (lines != null && lines.Length > 0)
	{
		ArrayList sorted = lines.Clone();
		sorted.SortCustom(Panel_Compare);
		PanelLine line;
		for (int i = 0; i < sorted.Length; i++)
		{
			sorted.GetArray(i, line, sizeof(line));
			if (!spectatorsDrawn && line.order > ORDER_SPECTATORS)
			{
				StrCat(text, maxlen, spectators);
				spectatorsDrawn = true;
			}
			if (line.text[0] != '\0')
			{
				StrCat(text, maxlen, line.text);
			}
		}
		delete sorted;
	}
	if (!spectatorsDrawn)
	{
		StrCat(text, maxlen, spectators);
	}
}
