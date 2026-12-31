// titan-challenges: which campaign lines become one public line when several players
// finish a step together (#5080, tests/test-titan-together.sp). together.sp shows them.

enum TogetherKind
{
	Together_Contract,
	Together_Pack,
	Together_Reward
}

/** One public line and the players it is about. */
enum struct TogetherLine
{
	TogetherKind kind;
	char text[160];                  // name of the contract or pack, or the reward
	char method[64];                 // reward only: "earned from a campaign contract"
	char quality[32];                // reward only
	bool rare;                       // reward only
	char who[TITAN_CHAT_NAME_BYTES]; // styled name of the first player
	int count;                       // how many players
	bool by[MAXPLAYERS + 1];         // which clients
}

/** Add `line` of `client` to `lines`: with the same line of other players, else on its own. */
void Together_Merge(ArrayList lines, TogetherLine line, int client)
{
	TogetherLine other;
	for (int i = 0; i < lines.Length; i++)
	{
		lines.GetArray(i, other);
		if (other.kind == line.kind && StrEqual(other.text, line.text) && StrEqual(other.method, line.method)
			&& StrEqual(other.quality, line.quality))
		{
			if (!other.by[client])
			{
				other.by[client] = true;
				other.count++;
				lines.SetArray(i, other);
			}
			return;
		}
	}
	line.by[client] = true;
	line.count = 1;
	lines.PushArray(line);
}

/** How many players the lines are about. */
int Together_Players(ArrayList lines)
{
	bool by[MAXPLAYERS + 1];
	int players;
	TogetherLine line;
	for (int i = 0; i < lines.Length; i++)
	{
		lines.GetArray(i, line);
		for (int client = 1; client <= MAXPLAYERS; client++)
		{
			if (line.by[client] && !by[client])
			{
				by[client] = true;
				players++;
			}
		}
	}
	return players;
}

/** A reward everyone reads about, also when a whole team is paid: not XP, credits, gems or a plain item. */
bool Together_IsRare(const char[] quality, const char[] many)
{
	return quality[0] != '\0' && !StrEqual(quality, "Common") && !StrEqual(quality, "Uncommon")
		&& !StrEqual(many, "XP") && !StrEqual(many, "Credits") && !StrEqual(many, "Gems");
}

/** Does `line` go to the other players? `players` is Together_Players of all lines shown with it. */
bool Together_IsPublic(TogetherLine line, int players)
{
	return line.kind != Together_Reward || line.rare || players == 1;
}

/** " and 9 other players" after the first name; empty for one player. */
void Together_Others(int count, char[] out, int maxlen)
{
	out[0] = '\0';
	if (count > 1)
	{
		FormatEx(out, maxlen, " and %d other player%s", count - 1, count == 2 ? "" : "s");
	}
}
