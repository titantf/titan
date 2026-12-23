// titan-hud: the title over the head follows its wearer (overhead.sp). Its
// height and text size come from the player's model scale and crouch (#1445,
// include/titan/overhead.inc), and it goes at once when the wearer is hidden
// (#1446, include/titan/hidden.inc). The title's entities are moved and
// resized in place, and only when the scale or the crouch changed. Each new
// player size is logged once per map with the heights it gives, for the title
// and for what titan-effects puts above it.

#define OVERHEAD_LOG_SIZES 16      // sizes logged per map at most
#define OVERHEAD_LOG_ICON  12.8    // an emote at normal size (titan-effects/afk_sprite.sp)

static float s_flScale[MAXPLAYERS + 1];    // the wearer's scale the title was last laid out for
static bool s_bDucked[MAXPLAYERS + 1];
static int s_iLogged[OVERHEAD_LOG_SIZES];  // sizes logged this map, in hundredths
static int s_iLoggedCount;

/** New map: every size is logged again. */
void OverheadSize_OnMapStart()
{
	s_iLoggedCount = 0;
}

/** One log line for a player size not seen on this map yet, with the values it gives (#1445). */
static void OverheadSize_Log(float scale)
{
	int size = RoundToNearest(scale * 100.0);
	for (int i = 0; i < s_iLoggedCount; i++)
	{
		if (s_iLogged[i] == size)
		{
			return;
		}
	}
	if (s_iLoggedCount >= OVERHEAD_LOG_SIZES)
	{
		return;
	}
	s_iLogged[s_iLoggedCount++] = size;
	LogMessage("Overhead: player size %.2f puts the title at %.1f units (%.1f crouched) with text size %.1f, an emote at %.1f alone and %.1f above a title",
		scale, Titan_OverheadTextHeight(scale, false), Titan_OverheadTextHeight(scale, true), Titan_OverheadTextSize(scale),
		Titan_OverheadIconHeight(scale, false, false, OVERHEAD_LOG_ICON),
		Titan_OverheadIconHeight(scale, false, true, OVERHEAD_LOG_ICON));
}

/** Read `client`'s size and crouch for a title about to be made. */
void OverheadSize_Read(int client)
{
	s_flScale[client] = Titan_OverheadPlayerScale(client);
	s_bDucked[client] = Titan_OverheadDucked(client);
	OverheadSize_Log(s_flScale[client]);
}

/** The height of `client`'s title above their feet, as last read. */
float OverheadSize_Height(int client)
{
	return Titan_OverheadTextHeight(s_flScale[client], s_bDucked[client]);
}

/** The text size of `client`'s title, as last read. */
float OverheadSize_Text(int client)
{
	return Titan_OverheadTextSize(s_flScale[client]);
}

/** Timer_Overhead: move and resize `client`'s title (`text`, or each of its letters) when they grew, shrank, crouched or stood up. */
void OverheadSize_Follow(int client, int text)
{
	if (Titan_OverheadPlayerScale(client) == s_flScale[client] && Titan_OverheadDucked(client) == s_bDucked[client])
	{
		return;
	}
	OverheadSize_Read(client);
	float height = OverheadSize_Height(client);
	float size = OverheadSize_Text(client);
	int letters = OverheadLetters_Count(client);
	if (letters == 0)
	{
		Titan_SetWorldTextLayout(text, height, size);
		return;
	}
	for (int i = 0; i < letters; i++)
	{
		int letter = EntRefToEntIndex(g_iOverheadLetter[client][i]);
		if (letter > MaxClients)
		{
			Titan_SetWorldTextLayout(letter, height, size);
		}
	}
}

/** The wearer cloaked, feigned death, turned invisible or disguised: the title goes now, not on the next tick (#1446). */
void Overhead_OnConditionAdded(int client, TFCond condition)
{
	if (Titan_HidesCondition(condition))
	{
		Overhead_Remove(client);
	}
}

/** One of those ended: the title is back a frame later, when no other one still hides the wearer (Overhead_Wanted). */
void Overhead_OnConditionRemoved(int client, TFCond condition)
{
	if (Titan_HidesCondition(condition) && IsClientInGame(client))
	{
		RequestFrame(Frame_OverheadSpawn, GetClientUserId(client));
	}
}
