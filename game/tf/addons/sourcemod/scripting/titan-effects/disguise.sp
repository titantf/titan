// titan-effects: the trail and the emote a disguised Spy copies (#1841). The
// enemies of the Spy see what the player in the disguise has equipped; the Spy
// and their team see neither, as before (their own ones are hidden while
// disguised). When to copy comes from include/titan/disguise.inc.
//
// The AFK sprite is not copied: the Spy moves, so they are not away. The
// Unusual effect of the emote is drawn by titan-hud (TitanEffects_HeadSprite).

#define DISGUISE_TICK 0.5

/** What the disguise copied: kept until it ends, also when the target dies or leaves. */
static char s_sTrailCopied[MAXPLAYERS + 1][PLATFORM_MAX_PATH];
static char s_sEmoteCopied[MAXPLAYERS + 1][PLATFORM_MAX_PATH];
static char s_sUnusualCopied[MAXPLAYERS + 1][96];
/** What is drawn of it. */
static int s_iAnchorCopy[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };
static int s_iCopyOf[TITAN_ENTITY_SLOTS];   // the Spy a copied trail or sprite hangs on

void Disguise_Init()
{
	Titan_DisguiseInit(Disguise_Copy, Disguise_End);
	CreateTimer(DISGUISE_TICK, Timer_Disguise, _, TIMER_REPEAT);
}

/** The anchor of the copied emote over `client`, or -1. */
int Disguise_Anchor(int client)
{
	return EntRefToEntIndex(s_iAnchorCopy[client]);
}

/** The effect of the copied emote ("" without one). */
void Disguise_Unusual(int client, char[] unusual, int maxlen)
{
	strcopy(unusual, maxlen, s_sUnusualCopied[client]);
}

/** TitanDisguiseCopy. */
public void Disguise_Copy(int spy, int target, bool first)
{
	char emote[PLATFORM_MAX_PATH], unusual[96];
	if (g_sCurrentEmote[target][0] != '\0' && !Emote_IsAfkSprite(g_sCurrentEmote[target]))
	{
		strcopy(emote, sizeof(emote), g_sCurrentEmote[target]);
		strcopy(unusual, sizeof(unusual), g_sEmoteUnusual[target]);
	}
	if (!StrEqual(emote, s_sEmoteCopied[spy]))
	{
		Disguise_RemoveEmote(spy);
		strcopy(s_sEmoteCopied[spy], sizeof(s_sEmoteCopied[]), emote);
	}
	strcopy(s_sUnusualCopied[spy], sizeof(s_sUnusualCopied[]), unusual);
	if (!StrEqual(g_sTrail[target], s_sTrailCopied[spy]) || !StrEqual(g_sTrailPaint[target], g_sTrailPaintCopied[spy]))
	{
		Disguise_RemoveTrail(spy);
		strcopy(s_sTrailCopied[spy], sizeof(s_sTrailCopied[]), g_sTrail[target]);
		strcopy(g_sTrailPaintCopied[spy], sizeof(g_sTrailPaintCopied[]), g_sTrailPaint[target]);
	}
	Disguise_Draw(spy);
	if (first && (s_sTrailCopied[spy][0] != '\0' || s_sEmoteCopied[spy][0] != '\0'))
	{
		LogMessage("Disguise: %N copies the effects of %N for the enemy team: trail %s, emote %s", spy, target,
			s_sTrailCopied[spy][0] == '\0' ? "none" : s_sTrailCopied[spy],
			s_sEmoteCopied[spy][0] == '\0' ? "none" : s_sEmoteCopied[spy]);
	}
}

/** TitanDisguiseEnd: nothing of the copied look stays. */
public void Disguise_End(int spy)
{
	Disguise_Hide(spy);
	s_sTrailCopied[spy][0] = '\0';
	g_sTrailPaintCopied[spy][0] = '\0';
	s_sEmoteCopied[spy][0] = '\0';
	s_sUnusualCopied[spy][0] = '\0';
}

/** Cloaked on top of the disguise: gone at once, and back from Timer_Disguise. */
void Disguise_Hide(int spy)
{
	Disguise_RemoveTrail(spy);
	Disguise_RemoveEmote(spy);
}

/** Changes of the targets, and copies that are missing: after a cloak, or when the map took them. */
public Action Timer_Disguise(Handle timer)
{
	Titan_DisguiseTick();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Titan_DisguiseOn(client) && IsClientInGame(client))
		{
			Disguise_Draw(client);
		}
	}
	return Plugin_Continue;
}

static void Disguise_Draw(int spy)
{
	if (!Titan_ShowsDisguise(spy) || Effects_IsGhost(spy))
	{
		Disguise_Hide(spy);
		return;
	}
	if (s_sTrailCopied[spy][0] != '\0' && EntRefToEntIndex(g_iTrailCopy[spy]) <= MaxClients)
	{
		int trail = Trail_Create(spy, s_sTrailCopied[spy], g_sTrailPaintCopied[spy]);
		if (trail != -1)
		{
			g_iTrailCopy[spy] = EntIndexToEntRef(trail);
			Disguise_Limit(trail, spy);
		}
	}
	if (s_sEmoteCopied[spy][0] != '\0' && Disguise_Anchor(spy) <= MaxClients)
	{
		int sprite;
		int anchor = Emote_Build(spy, s_sEmoteCopied[spy], sprite);
		if (anchor != -1)
		{
			s_iAnchorCopy[spy] = EntIndexToEntRef(anchor);
			Disguise_Limit(sprite, spy);
			EmoteLayout_Start(spy, anchor, sprite);
		}
	}
}

/** Only the enemies of `spy` get this entity. */
static void Disguise_Limit(int entity, int spy)
{
	if (!Titan_EntSlot(entity))
	{
		RemoveEntity(entity); // no slot to remember the Spy in: better no copy than one for everyone
		return;
	}
	s_iCopyOf[entity] = spy;
	Titan_LetHookDecide(entity);
	SDKHook(entity, SDKHook_SetTransmit, Hook_DisguiseTransmit);
}

public Action Hook_DisguiseTransmit(int entity, int viewer)
{
	Titan_LetHookDecide(entity);
	if (!Titan_EntSlot(entity) || !Effects_IsHuman(viewer) || !Visible_HasMaterial(entity, viewer))
	{
		return Plugin_Handled;
	}
	int spy = s_iCopyOf[entity];
	if (spy < 1 || !IsClientInGame(spy) || !Titan_DisguiseSentTo(spy, viewer) || !Titan_ShowsDisguise(spy))
	{
		return Plugin_Handled;
	}
	// Like the real trail: not in Low Performance Mode.
	return g_Settings[viewer].lowPerformance && EntRefToEntIndex(g_iTrailCopy[spy]) == entity ? Plugin_Handled : Plugin_Continue;
}

static void Disguise_RemoveTrail(int spy)
{
	int trail = EntRefToEntIndex(g_iTrailCopy[spy]);
	g_iTrailCopy[spy] = INVALID_ENT_REFERENCE;
	if (trail > MaxClients && IsValidEntity(trail))
	{
		RemoveEntity(trail);
	}
}

static void Disguise_RemoveEmote(int spy)
{
	int anchor = EntRefToEntIndex(s_iAnchorCopy[spy]);
	s_iAnchorCopy[spy] = INVALID_ENT_REFERENCE;
	if (anchor > MaxClients && IsValidEntity(anchor))
	{
		Titan_EndEffectsUnder(anchor);
		AcceptEntityInput(anchor, "KillHierarchy");
	}
}
