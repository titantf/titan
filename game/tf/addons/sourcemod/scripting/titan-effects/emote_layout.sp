// titan-effects: where the emote or AFK sprite floats and how big it is
// (#1445, include/titan/overhead.inc). It sits just above the head at any
// player size, crouched or not, and above the title (titan-hud) when the
// player wears one. The live sprite is moved and resized in place, and only
// when one of those changed.

#define EMOTE_LAYOUT_TICK 0.2
#define EMOTE_ICON_UNITS 12.8          // a 128 px emote at EMOTE_SCALE
#define EMOTE_AFK_ICON_UNITS 15.36     // the 256 px AFK sprite at EMOTE_AFK_SCALE
#define EMOTE_CHILDREN_MAX 64          // entities on a player looked through for a title

static int s_iSprite[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };
static float s_flScale[MAXPLAYERS + 1];
static bool s_bDucked[MAXPLAYERS + 1];
static bool s_bTitled[MAXPLAYERS + 1];

void EmoteLayout_Init()
{
	CreateTimer(EMOTE_LAYOUT_TICK, Timer_EmoteLayout, _, TIMER_REPEAT);
}

/** A text floats over the player: their title, or a legend's name. */
static bool EmoteLayout_HasText(int client)
{
	char classname[32];
	int child = GetEntPropEnt(client, Prop_Data, "m_hMoveChild");
	for (int i = 0; child != -1 && i < EMOTE_CHILDREN_MAX; i++)
	{
		if (GetEntityClassname(child, classname, sizeof(classname)) && StrEqual(classname, "point_worldtext"))
		{
			return true;
		}
		child = GetEntPropEnt(child, Prop_Data, "m_hMovePeer");
	}
	return false;
}

/** Put the sprite and its anchor (parented to the player) at the place and size last read. */
static void EmoteLayout_Apply(int client, int anchor, int sprite)
{
	bool afk = g_bEmoteAfkDrawn[client];
	float pos[3];
	pos[2] = Titan_OverheadIconHeight(s_flScale[client], s_bDucked[client], s_bTitled[client],
		afk ? EMOTE_AFK_ICON_UNITS : EMOTE_ICON_UNITS);
	TeleportEntity(anchor, pos, NULL_VECTOR, NULL_VECTOR); // parented: in the player's space
	SetVariantFloat((afk ? EMOTE_AFK_SCALE : EMOTE_SCALE) * Titan_OverheadFactor(s_flScale[client]));
	AcceptEntityInput(sprite, "SetScale");
}

/** A new sprite on `client`; its anchor is parented and g_bEmoteAfkDrawn is set. */
void EmoteLayout_Start(int client, int anchor, int sprite)
{
	s_iSprite[client] = EntIndexToEntRef(sprite);
	s_flScale[client] = Titan_OverheadPlayerScale(client);
	s_bDucked[client] = Titan_OverheadDucked(client);
	s_bTitled[client] = EmoteLayout_HasText(client);
	EmoteLayout_Apply(client, anchor, sprite);
}

/** Every 0.2 s: follow the players with a sprite up who changed size, crouched, or got or lost their title. */
public Action Timer_EmoteLayout(Handle timer)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_iEmoteAnchor[client] == INVALID_ENT_REFERENCE || !IsClientInGame(client))
		{
			continue;
		}
		int anchor = EntRefToEntIndex(g_iEmoteAnchor[client]);
		int sprite = EntRefToEntIndex(s_iSprite[client]);
		if (anchor <= MaxClients || sprite <= MaxClients)
		{
			continue;
		}
		float scale = Titan_OverheadPlayerScale(client);
		bool ducked = Titan_OverheadDucked(client);
		bool titled = EmoteLayout_HasText(client);
		if (scale == s_flScale[client] && ducked == s_bDucked[client] && titled == s_bTitled[client])
		{
			continue;
		}
		s_flScale[client] = scale;
		s_bDucked[client] = ducked;
		s_bTitled[client] = titled;
		EmoteLayout_Apply(client, anchor, sprite);
	}
	return Plugin_Continue;
}

/** A frame after a hiding condition ended: the emote and trail are back when no other one still hides the player (#1446). */
public void Frame_EffectsUnhide(int userid)
{
	int client = GetClientOfUserId(userid);
	if (!Effects_IsHuman(client) || !IsPlayerAlive(client) || Titan_IsHidden(client))
	{
		return;
	}
	Trail_Schedule(client);
	if (EntRefToEntIndex(g_iEmoteAnchor[client]) <= MaxClients)
	{
		Emote_Show(client);
	}
}
