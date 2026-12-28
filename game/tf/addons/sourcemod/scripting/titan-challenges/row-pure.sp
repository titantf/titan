// titan-challenges: one row of a challenge list. Pure: no players, no
// titan-api (tests/test-titan-challenge-rows.sp). Needs <titan/menu>.

/** Letters a challenge's name keeps next to a long mission name. */
#define ROW_NAME_MIN 11
/** Fewer than these for both names: the row has no mission. */
#define ROW_NAMES_MIN 20

int Row_Letters(const char[] text)
{
	int letters = 0;
	for (int i = 0; text[i] != '\0'; i++)
	{
		if ((text[i] & 0xC0) != 0x80)
		{
			letters++;
		}
	}
	return letters;
}

/**
 * "★ Giant Hunter (On Titan) 0/1" in TITAN_MENU_WIDTH letters; `mission` is
 * empty for none. When both names do not fit, "Ep 2 Hard: Escape" is only
 * "Ep 2 Hard" first, then the challenge's name is cut, and the mission's last:
 * it tells challenges with one name apart (#3760). `count` is never cut.
 */
void Row_Text(char[] out, int maxlen, const char[] name, const char[] mission, const char[] count, bool tracked)
{
	char star[8], first[64], last[64];
	strcopy(star, sizeof(star), tracked ? "★ " : "");
	int width = TITAN_MENU_WIDTH - strlen(count) - (tracked ? 3 : 1);
	int room = width - strlen(" ()");
	if (mission[0] == '\0' || room < ROW_NAMES_MIN)
	{
		TitanMenu_Fit(first, sizeof(first), name, width < 12 ? 12 : width);
		FormatEx(out, maxlen, "%s%s %s", star, first, count);
		return;
	}
	char label[64];
	strcopy(label, sizeof(label), mission);
	int letters = Row_Letters(name);
	int title = StrContains(label, ": ");
	if (title > 0 && letters + Row_Letters(label) > room)
	{
		label[title] = '\0';
	}
	int keep = room - Row_Letters(label);
	if (keep < ROW_NAME_MIN)
	{
		keep = ROW_NAME_MIN;
	}
	if (keep > letters)
	{
		keep = letters;
	}
	TitanMenu_Fit(first, sizeof(first), name, keep);
	TitanMenu_Fit(last, sizeof(last), label, room - keep);
	FormatEx(out, maxlen, "%s%s (%s) %s", star, first, last, count);
}
