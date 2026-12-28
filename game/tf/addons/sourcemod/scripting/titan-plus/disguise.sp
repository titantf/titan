// titan-plus: the Titan+ trail and the lost trails a disguised Spy copies
// (#1841). The enemies of the Spy see what the player in the disguise wears;
// the Spy and their team see none, as before. When to copy comes from
// include/titan/disguise.inc.
//
// - A "Random" point copies the effect that player has right now.
// - The special point is an attribute that the game draws for everyone, so its
//   copy is a particle at the Spy's feet: that is where the game has it.
// - Enemies see the model of the disguise class, and the attachment points have
//   another number on each class: the copies take the number of that class.

#define DISGUISE_TICK 0.5
#define DISGUISE_CLASSES 10

static const char s_ClassModels[DISGUISE_CLASSES][] =
{
	"", "scout", "sniper", "soldier", "demo", "medic", "heavy", "pyro", "spy", "engineer"
};

/** What the disguise copied: kept until it ends, also when the target dies or leaves. */
static int s_iTypeCopied[MAXPLAYERS + 1];
static char s_sColorCopied[MAXPLAYERS + 1][PLUS_HEX_MAX];
static char s_sLostCopied[MAXPLAYERS + 1][LOST_POINTS][LOST_VALUE_MAX];   // particle names, also the special one
/** What is drawn of it. */
static int s_iTrailCopy[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };
static int s_iLostCopy[MAXPLAYERS + 1][LOST_POINTS];
/** The attachment points of each class model, 0 is not there. */
static int s_iAttachment[DISGUISE_CLASSES][LOST_POINTS - 1];
static bool s_bAttachmentRead[DISGUISE_CLASSES];

void Disguise_Init()
{
	for (int client = 0; client <= MaxClients; client++)
	{
		for (int i = 0; i < LOST_POINTS; i++)
		{
			s_iLostCopy[client][i] = INVALID_ENT_REFERENCE;
		}
	}
	Titan_DisguiseInit(Disguise_Copy, Disguise_End);
	CreateTimer(DISGUISE_TICK, Timer_Disguise, _, TIMER_REPEAT);
}

/** TitanDisguiseCopy. */
public void Disguise_Copy(int spy, int target, bool first)
{
	int type = g_Plus[target].plus ? g_Plus[target].trailType : 0;
	if (type != s_iTypeCopied[spy] || !StrEqual(g_Plus[target].trailColor, s_sColorCopied[spy]))
	{
		Disguise_RemoveTrail(spy);
		s_iTypeCopied[spy] = type;
		strcopy(s_sColorCopied[spy], sizeof(s_sColorCopied[]), g_Plus[target].trailColor);
	}
	int team = GetEntProp(spy, Prop_Send, "m_nDisguiseTeam");
	int points;
	char particle[LOST_VALUE_MAX];
	for (int i = 0; i < LOST_POINTS; i++)
	{
		Disguise_Particle(target, i, team, particle, sizeof(particle));
		if (!StrEqual(particle, s_sLostCopied[spy][i]))
		{
			Disguise_RemoveLost(spy, i);
			strcopy(s_sLostCopied[spy][i], LOST_VALUE_MAX, particle);
		}
		if (particle[0] != '\0')
		{
			points++;
		}
	}
	Disguise_Draw(spy);
	if (first && (type > 0 || points > 0))
	{
		LogMessage("Disguise: %N copies the Titan+ effects of %N for the enemy team: trail type %d (0 is none), colour %s, %d lost trails",
			spy, target, type, s_sColorCopied[spy][0] == '\0' ? "white" : s_sColorCopied[spy], points);
	}
}

/** The particle that `target` has at `point`, "" without one. */
static void Disguise_Particle(int target, int point, int team, char[] particle, int maxlen)
{
	particle[0] = '\0';
	// The hat effects are free (#1817): the copy shows what the target may wear and shows.
	if (g_bLostOver[target][point] || !Lost_MayWear(target, point, g_sLost[target][point]))
	{
		return;
	}
	strcopy(particle, maxlen, StrEqual(g_sLost[target][point], "Random") ? g_sLostPicked[target][point] : g_sLost[target][point]);
	if (point == LOST_POINTS - 1 && particle[0] != '\0')
	{
		char special[LOST_VALUE_MAX];
		strcopy(special, sizeof(special), particle);
		Disguise_Special(special, team, particle, maxlen);
	}
}

/** The special point holds an effect number: its particle has the same name in lost_data.sp. */
static void Disguise_Special(const char[] value, int team, char[] particle, int maxlen)
{
	particle[0] = '\0';
	char name[LOST_VALUE_MAX];
	for (int i = 0; i < sizeof(g_sLostSpecial); i++)
	{
		if (StrEqual(value, g_sLostSpecial[i]))
		{
			strcopy(name, sizeof(name), g_sLostSpecialNames[i]);
			break;
		}
	}
	if (name[0] == '\0')
	{
		return;
	}
	ReplaceString(name, sizeof(name), "(Team Colored)", team == view_as<int>(TFTeam_Blue) ? "(BLU)" : "(RED)");
	for (int i = 0; i < sizeof(g_sLostNames); i++)
	{
		if (StrEqual(name, g_sLostNames[i]))
		{
			strcopy(particle, maxlen, g_sLostParticles[i]);
			return;
		}
	}
}

/** TitanDisguiseEnd: nothing of the copied look stays. */
public void Disguise_End(int spy)
{
	Disguise_Hide(spy);
	s_iTypeCopied[spy] = 0;
	s_sColorCopied[spy][0] = '\0';
	for (int i = 0; i < LOST_POINTS; i++)
	{
		s_sLostCopied[spy][i][0] = '\0';
	}
}

/** Cloaked on top of the disguise: gone at once, and back from Timer_Disguise. */
void Disguise_Hide(int spy)
{
	Disguise_RemoveTrail(spy);
	for (int i = 0; i < LOST_POINTS; i++)
	{
		Disguise_RemoveLost(spy, i);
	}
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
	if (!Titan_ShowsDisguise(spy))
	{
		Disguise_Hide(spy);
		return;
	}
	if (s_iTypeCopied[spy] > 0 && EntRefToEntIndex(s_iTrailCopy[spy]) <= MaxClients)
	{
		int trail = Trail_Create(spy, s_iTypeCopied[spy], s_sColorCopied[spy]);
		if (trail != -1)
		{
			s_iTrailCopy[spy] = EntIndexToEntRef(trail);
			Disguise_Limit(trail, spy);
		}
	}
	float zero[3];
	int class = GetEntProp(spy, Prop_Send, "m_nDisguiseClass");
	for (int i = 0; i < LOST_POINTS; i++)
	{
		if (s_sLostCopied[spy][i][0] == '\0' || EntRefToEntIndex(s_iLostCopy[spy][i]) > MaxClients)
		{
			continue;
		}
		int attachment = i == LOST_POINTS - 1 ? 0 : Disguise_Attachment(class, i);
		if (i < LOST_POINTS - 1 && attachment == 0)
		{
			continue;
		}
		int entity = Lost_Create(spy, s_sLostCopied[spy][i]);
		if (entity == -1)
		{
			continue;
		}
		TeleportEntity(entity, zero, zero, NULL_VECTOR); // parented: in the player's space
		if (attachment > 0)
		{
			SetEntProp(entity, Prop_Send, "m_iParentAttachment", attachment);
		}
		s_iLostCopy[spy][i] = EntIndexToEntRef(entity);
		Disguise_Limit(entity, spy);
	}
}

/** The number of lost trail point `point` on the model of `class`, 0 without one. Read once per class. */
static int Disguise_Attachment(int class, int point)
{
	if (class <= 0 || class >= DISGUISE_CLASSES)
	{
		return 0;
	}
	if (!s_bAttachmentRead[class])
	{
		if (!Titan_CanSpawnEntity())
		{
			return 0; // asked again on the next tick
		}
		char model[PLATFORM_MAX_PATH];
		FormatEx(model, sizeof(model), "models/player/%s.mdl", s_ClassModels[class]);
		int prop = CreateEntityByName("prop_dynamic_override");
		if (prop <= MaxClients || !IsValidEntity(prop))
		{
			return 0;
		}
		PrecacheModel(model, true);
		SetEntityModel(prop, model);
		for (int i = 0; i < LOST_POINTS - 1; i++)
		{
			s_iAttachment[class][i] = LookupEntityAttachment(prop, g_sLostAttachments[i]);
		}
		RemoveEntity(prop);
		s_bAttachmentRead[class] = true;
	}
	return s_iAttachment[class][point];
}

/** Only the enemies of `spy` get this entity. */
static void Disguise_Limit(int entity, int spy)
{
	SetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity", spy);
	Effects_SetFlags(entity);
	SDKHook(entity, SDKHook_SetTransmit, Hook_DisguiseTransmit);
}

public Action Hook_DisguiseTransmit(int entity, int viewer)
{
	Effects_SetFlags(entity);
	if (!Plus_IsHuman(viewer))
	{
		return Plugin_Handled;
	}
	int spy = GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity");
	if (spy <= 0 || spy > MaxClients || !IsClientInGame(spy) || !Titan_DisguiseSentTo(spy, viewer) || !Titan_ShowsDisguise(spy))
	{
		return Plugin_Handled;
	}
	// Like the real ones: `hideEffects` is for the lost trails, Low Performance Mode for the Titan+ trail too.
	bool trail = EntRefToEntIndex(s_iTrailCopy[spy]) == entity;
	return (trail ? g_bLowPerformance[viewer] : g_bHideEffects[viewer]) ? Plugin_Handled : Plugin_Continue;
}

static void Disguise_RemoveTrail(int spy)
{
	Disguise_Kill(s_iTrailCopy[spy]);
	s_iTrailCopy[spy] = INVALID_ENT_REFERENCE;
}

static void Disguise_RemoveLost(int spy, int point)
{
	Disguise_Kill(s_iLostCopy[spy][point]);
	s_iLostCopy[spy][point] = INVALID_ENT_REFERENCE;
}

static void Disguise_Kill(int ref)
{
	int entity = EntRefToEntIndex(ref);
	if (entity > MaxClients && IsValidEntity(entity))
	{
		RemoveEntity(entity);
	}
}
