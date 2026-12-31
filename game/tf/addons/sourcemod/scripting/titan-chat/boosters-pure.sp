// titan-chat: the chat line that thanks the boosters of a server (boosters.sp, titantf/titan#6311),
// without the server. Tested in tests/test-titan-chat-boosters.sp.

/** Bytes of names in one line: with the words around them it stays one chat message. */
#define BOOSTERS_NAMES_MAX 150

/**
 * "Anna", "Anna and Ben", "Anna, Ben and 3 more": as many of the `count` names as fit in `max`
 * bytes, whole ones only. Returns how many are named.
 */
int Boosters_Names(ArrayList names, int count, int max, char[] out, int maxlen)
{
	out[0] = '\0';
	int shown = 0, used = 0;
	char name[MAX_NAME_LENGTH];
	while (shown < names.Length && shown < count)
	{
		names.GetString(shown, name, sizeof(name));
		used += strlen(name) + 2;
		if (used > max)
		{
			break;
		}
		shown++;
	}
	for (int i = 0; i < shown; i++)
	{
		names.GetString(i, name, sizeof(name));
		bool last = i == count - 1;
		Format(out, maxlen, "%s%s%s", out, i == 0 ? "" : last ? " and " : ", ", name);
	}
	if (shown > 0 && shown < count)
	{
		Format(out, maxlen, "%s and %d more", out, count - shown);
	}
	return shown;
}
