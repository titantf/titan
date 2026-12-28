// titan-hud: a shimmering title over the head drawn letter by letter (#1321).
// One point_worldtext has one colour, so a title with a sweeping gradient
// (#1343: the Titan+ title, a title of the day or a title's own) is one
// entity per letter (include/titan/common/shimmer-letters.inc places each
// exactly where it sits in the whole word), and each letter takes its own
// colour along the title's gradient (Overhead_GradientColor), the gradient
// moving left to right over time like the New Year text. Each letter entity is an overhead title in every other way:
// owned by the wearer in g_iOverheadOwner, hidden and shown by
// Overhead_Transmit, dimmed in a fight. The first letter's entity is
// g_iOverhead, so the rest of overhead.sp sees one title. Where the edict
// room is short the title falls back to one entity shimmering as a whole.

int g_iOverheadLetter[MAXPLAYERS + 1][TITAN_LETTERS_MAX];         // entity refs
float g_flOverheadLetterAt[MAXPLAYERS + 1][TITAN_LETTERS_MAX];    // letter centre across the word, 0..1
int g_iOverheadLetterSent[MAXPLAYERS + 1][TITAN_LETTERS_MAX];     // the r, g, b, a last sent, packed
int g_iOverheadLetterCount[MAXPLAYERS + 1];                       // 0 = one entity for the whole title

/** Letter entities over `client`'s head, 0 when the title is one entity. */
int OverheadLetters_Count(int client)
{
	return g_iOverheadLetterCount[client];
}

/** Remove every letter entity of `client` (the first is g_iOverhead, cleared too). */
void OverheadLetters_Remove(int client)
{
	int count = g_iOverheadLetterCount[client];
	if (count == 0)
	{
		return;
	}
	for (int i = 0; i < count; i++)
	{
		OverheadLetters_Kill(EntRefToEntIndex(g_iOverheadLetter[client][i]));
	}
	g_iOverheadLetterCount[client] = 0;
	g_iOverhead[client] = INVALID_ENT_REFERENCE;
}

static void OverheadLetters_Kill(int text)
{
	if (text <= MaxClients)
	{
		return;
	}
	if (Titan_EntSlot(text))
	{
		g_iOverheadOwner[text] = 0;
	}
	RemoveEntity(text);
}

static int OverheadLetters_Pack(const int color[4])
{
	return (color[3] << 24) | (color[0] << 16) | (color[1] << 8) | color[2];
}

/** The colour of letter `i` of `client`'s title now, at `alpha`. */
static void OverheadLetters_Color(int client, int i, int alpha, int color[4])
{
	int rgb[3];
	Overhead_GradientColor(client, g_flOverheadLetterAt[client][i], rgb);
	color[0] = rgb[0];
	color[1] = rgb[1];
	color[2] = rgb[2];
	color[3] = alpha;
}

/**
 * `message` over `client`'s head one entity per letter, shimmering in the
 * title's gradient. False, with nothing left behind, when it has more letters than
 * TITAN_LETTERS_MAX, a character TF2 Build's table lacks, or no edict room for
 * every letter (a title missing letters would misread).
 */
bool OverheadLetters_Create(int client, const char[] message, int alpha)
{
	OverheadLetters_Remove(client);
	if (strlen(message) > TITAN_LETTERS_MAX || Titan_BuildWidth(message) <= 0)
	{
		return false;
	}
	if (!Titan_EntityRoom(TITAN_ENTITY_RESERVE + strlen(message))) // once for all letters (#4292)
	{
		return false;
	}
	int count = 0;
	char part[64];
	float spacing, centre;
	for (int i = 0; message[i] != '\0'; i++)
	{
		if (!Titan_LetterLayout(message, i, part, sizeof(part), spacing, centre))
		{
			continue; // a space: nothing to draw
		}
		g_flOverheadLetterAt[client][count] = centre;
		int color[4];
		OverheadLetters_Color(client, count, alpha, color);
		int text = Titan_CreateWorldText(client, part, OverheadSize_Height(client), OverheadSize_Text(client), color,
			TITAN_WORLDTEXT_FONT_BUILD, TITAN_WORLDTEXT_FACE_PLAYER, spacing, true);
		if (text <= 0 || !Titan_EntSlot(text))
		{
			if (text > 0)
			{
				RemoveEntity(text);
			}
			g_iOverheadLetterCount[client] = count;
			OverheadLetters_Remove(client);
			return false;
		}
		g_iOverheadOwner[text] = client;
		SDKHook(text, SDKHook_SetTransmit, Overhead_Transmit);
		g_iOverheadLetter[client][count] = EntIndexToEntRef(text);
		g_iOverheadLetterSent[client][count] = OverheadLetters_Pack(color);
		count++;
	}
	g_iOverheadLetterCount[client] = count;
	if (count == 0)
	{
		return false;
	}
	g_iOverhead[client] = g_iOverheadLetter[client][0];
	return true;
}

/** Recolour each letter of `client`'s title for now (each tick), sending only the letters whose colour changed. */
void OverheadLetters_Paint(int client, int alpha)
{
	int color[4];
	for (int i = 0; i < g_iOverheadLetterCount[client]; i++)
	{
		int text = EntRefToEntIndex(g_iOverheadLetter[client][i]);
		if (text <= MaxClients)
		{
			continue;
		}
		OverheadLetters_Color(client, i, alpha, color);
		int packed = OverheadLetters_Pack(color);
		if (packed != g_iOverheadLetterSent[client][i])
		{
			Titan_SetWorldTextColor(text, color);
			g_iOverheadLetterSent[client][i] = packed;
		}
	}
}
