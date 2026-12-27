// titan-mvm: the gold body of an Australium robot (#1711). charge-look.sp asks for it; a robot without
// a gold model here (Spy, Medic, Engineer, a mission's own model) keeps the tint.
//
// The robot's custom model, which the game draws anyway, becomes our gold copy of it
// (titan/gold-robot): no entity, no wearable. On death it stays on, so the one body the game makes is
// gold too and there is never a second one (#1654). The next spawn takes it off, before the mission
// gives the bot its new model.
//
// A zombie robot of a Halloween mission (#1846) has no robot model: it is the plain player model in
// its zombie skin, with a Voodoo-Cursed Soul on it. It gets the Golden skin's body of its class
// instead (titan-cosmetics/skin_statue.sp), and its soul is not drawn while it is gold.
//
// The robot's own model is one for everyone, and a game without our files would draw no robot. So a robot is gold only
// while everybody here, and everybody who is joining, has Titan Launcher, whose pack has the files. With anyone else
// they keep TF2's model and the tint (titantf/titan#2074).
//
// The files: scripts/game/golden-models.py makes them, setup-golden.sh puts them on the server. They are not
// in the downloads table: the 25 files were seven seconds of every first join (titantf/titan#1690).

static const char s_sGoldParts[][] = { ".mdl", ".vvd", ".dx90.vtx", ".phy" };
static const char s_sGoldMaterial[] = "materials/models/titan/gold2/gold2.vmt";
static bool s_bGoldReady[TITAN_GOLD_ROBOTS];

#define GOLD_EF_NODRAW 0x20 // the entity is not drawn

void Gold_OnMapStart()
{
	for (int index = 0; index < TITAN_GOLD_ROBOTS; index++)
	{
		s_bGoldReady[index] = false;
	}
	if (!Mvm_MapContains("mvm_") && !Visitor_MapMayHave())
	{
		return;
	}
	int ready = 0;
	bool material = FileExists(s_sGoldMaterial, true);
	for (int index = 0; material && index < TITAN_GOLD_ROBOTS; index++)
	{
		s_bGoldReady[index] = Gold_Load(index);
		ready += s_bGoldReady[index] ? 1 : 0;
	}
	LogMessage("Australium robots: %d of %d gold robot models ready, for a game of Titan Launcher players (else the tint)", ready, TITAN_GOLD_ROBOTS);
}

/** Precaches the gold model of this robot. False when one of its files is missing. */
static bool Gold_Load(int index)
{
	char model[PLATFORM_MAX_PATH];
	Titan_GoldRobotModel(index, model, sizeof(model));
	return Gold_HasParts(model) && PrecacheModel(model, true) > 0;
}

/** All files of the model are on this server. */
static bool Gold_HasParts(const char[] model)
{
	char path[PLATFORM_MAX_PATH];
	for (int part = 0; part < sizeof(s_sGoldParts); part++)
	{
		Gold_Part(model, part, path, sizeof(path));
		if (!FileExists(path, true))
		{
			return false;
		}
	}
	return true;
}

static void Gold_Part(const char[] model, int part, char[] path, int maxlen)
{
	strcopy(path, maxlen, model);
	ReplaceString(path, maxlen, ".mdl", s_sGoldParts[part], false);
}

/** Everybody in the game has the files, and everybody on the way in: they would see an error sign for a moment. */
static bool Gold_AllHaveFiles()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientConnected(client) && !IsFakeClient(client) && !Titan_HasLauncherFiles(client))
		{
			return false;
		}
	}
	return true;
}

/** Puts the gold body on. True while the robot wears it, false for a robot that has none or may not have it now. */
bool Gold_Dress(int client)
{
	if (!Gold_AllHaveFiles())
	{
		Titan_GoldBodyShade(client, false);
		Gold_Undress(client);
		return false;
	}
	char model[PLATFORM_MAX_PATH];
	GetEntPropString(client, Prop_Send, "m_iszCustomModel", model, sizeof(model));
	if (StrContains(model, TITAN_GOLD_ROBOT_DIR, false) == 0)
	{
		return true;
	}
	int index = Titan_GoldRobotFor(model);
	if (index == -1)
	{
		return Gold_DressZombie(client, model, sizeof(model));
	}
	if (!s_bGoldReady[index])
	{
		return false;
	}
	Titan_GoldRobotModel(index, model, sizeof(model));
	Gold_SetModel(client, model);
	return true;
}

/** The same for a zombie robot whose custom model is `model`; false for a robot that is none. */
static bool Gold_DressZombie(int client, char[] model, int maxlen)
{
	int soul = Gold_Soul(client);
	if (!Gold_IsZombieBody(model))
	{
		if (soul == -1 || !Titan_IsPlayerModel(model)
			|| !Titan_GoldZombieModel(view_as<int>(TF2_GetPlayerClass(client)), model, maxlen) || !Gold_ZombieReady(model))
		{
			return false;
		}
		Gold_SetModel(client, model);
	}
	Gold_ShowSoul(soul, false);
	return true;
}

static bool Gold_IsZombieBody(const char[] model)
{
	char copy[PLATFORM_MAX_PATH];
	strcopy(copy, sizeof(copy), model);
	return Titan_StockZombieOf(copy, sizeof(copy));
}

/** titan-cosmetics has this body and its material ready. */
static bool Gold_ZombieReady(const char[] model)
{
	return Gold_HasParts(model) && FileExists(TITAN_GOLD_ZOMBIE_MATERIAL, true) && IsModelPrecached(model);
}

/** The Voodoo-Cursed Soul a zombie robot wears, -1 for none. */
int Gold_Soul(int client)
{
	int entity = -1;
	while ((entity = FindEntityByClassname(entity, "tf_wearable")) != -1)
	{
		if (GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity") == client && Titan_IsSoul(GetEntProp(entity, Prop_Send, "m_iItemDefinitionIndex")))
		{
			return entity;
		}
	}
	return -1;
}

static void Gold_ShowSoul(int soul, bool show)
{
	if (soul == -1)
	{
		return;
	}
	int effects = GetEntProp(soul, Prop_Send, "m_fEffects");
	int wanted = show ? effects & ~GOLD_EF_NODRAW : effects | GOLD_EF_NODRAW;
	if (wanted != effects)
	{
		SetEntProp(soul, Prop_Send, "m_fEffects", wanted);
	}
}

/** Gives the robot TF2's own model back; does nothing when something else is on it. */
void Gold_Undress(int client)
{
	char model[PLATFORM_MAX_PATH];
	GetEntPropString(client, Prop_Send, "m_iszCustomModel", model, sizeof(model));
	if (IsFakeClient(client) && Titan_StockZombieOf(model, sizeof(model))) // a player's is their Golden skin
	{
		Gold_SetModel(client, "");
		Gold_ShowSoul(Gold_Soul(client), true);
		return;
	}
	if (Titan_StockRobotOf(model, sizeof(model), GetEntProp(client, Prop_Send, "m_bIsMiniBoss") != 0))
	{
		PrecacheModel(model, true);
		Gold_SetModel(client, model);
	}
}

/** The robot dies in its gold body: the zombie parts go now, or they would lie on it. */
void Gold_OnDeath(int client)
{
	char model[PLATFORM_MAX_PATH];
	GetEntPropString(client, Prop_Send, "m_iszCustomModel", model, sizeof(model));
	int soul = IsFakeClient(client) && Gold_IsZombieBody(model) ? Gold_Soul(client) : -1;
	if (soul != -1)
	{
		TF2_RemoveWearable(client, soul);
	}
}

/** `model` "" is TF2's plain player model. */
static void Gold_SetModel(int client, const char[] model)
{
	SetVariantString(model);
	AcceptEntityInput(client, "SetCustomModel");
	SetEntProp(client, Prop_Send, "m_bUseClassAnimations", model[0] != '\0' ? 1 : 0);
}
