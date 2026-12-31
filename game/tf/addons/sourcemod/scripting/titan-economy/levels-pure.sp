// titan-economy: level-ups waiting to be told to the others (tests/test-titan-together.sp).

/** More players than this in one moment share one line. */
#define LEVELS_NAMED 2

/** The "has reached" line of one player. */
enum struct LevelLine
{
	int client;
	char who[TITAN_CHAT_NAME_BYTES];
	char text[512];
}

/** Add `line`; a player who levels up again keeps one line, the newest. */
void Levels_Put(ArrayList lines, LevelLine line)
{
	int at = lines.FindValue(line.client, LevelLine::client);
	if (at == -1)
	{
		lines.PushArray(line);
		return;
	}
	lines.SetArray(at, line);
}
