// titan-mvm: the name above a charged robot's head (#1461): its tier and robot name in the tier's
// colour, such as "Australium Soldier". charge-look.sp calls it, so the name comes and goes with
// the rest of the look: never over a cloaked, disguised or invisible robot, gone on death.
//
// One point_worldtext per robot (include/titan/common/worldtext.inc), as over the legends. Its
// height and size come from include/titan/overhead.inc (#1445), so it stays clear of the head of a
// robot of any size. It is sent only to players within NAME_RANGE, and not to one who watches
// through the robot's eyes. titan_mvm_charge_name 0 switches it off on its own.
//
// Nothing here asks for a team or a map: any robot that Look_Start dresses gets its name.

#define NAME_SIZE 7.5 // the letters over a robot of normal size, as LEGENDS_TAG_SIZE
#define NAME_RANGE 2500.0
#define NAME_OBSERVER_IN_EYE 4

ConVar g_cvName;

static int g_iName[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };
static int g_iNameOwner[TITAN_ENTITY_SLOTS];             // the robot under this text
static char g_sName[MAXPLAYERS + 1][48];
static float g_fNameScale[MAXPLAYERS + 1];               // the size and crouch it was placed for
static bool g_bNameDucked[MAXPLAYERS + 1];
static bool g_bNameNear[MAXPLAYERS + 1][MAXPLAYERS + 1]; // [robot][player], read every second

void Name_Init()
{
	g_cvName = CreateConVar("titan_mvm_charge_name", "1", "Charged robots have their name above their head in their tier's colour (0 off)", _, true, 0.0, true, 1.0);
}

/** What the robot is called while it is charged. */
void Name_Set(int client, int tier, const char[] label)
{
	Charge_NameText(tier, label, g_sName[client], sizeof(g_sName[]));
}

bool Name_Shown(int client)
{
	return EntRefToEntIndex(g_iName[client]) > MaxClients;
}

/** Only the state: on a map change the entities are gone already. */
void Name_Forget(int client)
{
	g_iName[client] = INVALID_ENT_REFERENCE;
}

void Name_Remove(int client)
{
	int text = EntRefToEntIndex(g_iName[client]);
	g_iName[client] = INVALID_ENT_REFERENCE;
	if (text > MaxClients)
	{
		if (Titan_EntSlot(text))
		{
			g_iNameOwner[text] = 0;
		}
		RemoveEntity(text);
	}
}

/** Every second for a living charged robot that shows itself: makes its name, or moves it with its size. */
void Name_Refresh(int client, int tier)
{
	if (!g_cvName.BoolValue)
	{
		Name_Remove(client);
		return;
	}
	Name_FindNear(client);
	float scale = Titan_OverheadPlayerScale(client);
	bool ducked = Titan_OverheadDucked(client);
	float height = Titan_OverheadTextHeight(scale, ducked, NAME_SIZE);
	float size = Titan_OverheadTextSize(scale, NAME_SIZE);
	int text = EntRefToEntIndex(g_iName[client]);
	if (text > MaxClients)
	{
		if (scale != g_fNameScale[client] || ducked != g_bNameDucked[client])
		{
			Titan_SetWorldTextLayout(text, height, size);
		}
	}
	else
	{
		int color[4];
		color[0] = g_iChargeNameColor[tier][0];
		color[1] = g_iChargeNameColor[tier][1];
		color[2] = g_iChargeNameColor[tier][2];
		color[3] = 255;
		text = Titan_CreateWorldText(client, g_sName[client], height, size, color);
		if (text <= 0)
		{
			return; // no room for an entity: the next second tries again
		}
		if (!Titan_EntSlot(text))
		{
			RemoveEntity(text);
			return;
		}
		g_iNameOwner[text] = client;
		g_iName[client] = EntIndexToEntRef(text);
		SDKHook(text, SDKHook_SetTransmit, Name_Transmit);
	}
	g_fNameScale[client] = scale;
	g_bNameDucked[client] = ducked;
}

/** Who may read this robot's name for the next second. */
static void Name_FindNear(int client)
{
	float at[3];
	GetClientAbsOrigin(client, at);
	for (int viewer = 1; viewer <= MaxClients; viewer++)
	{
		g_bNameNear[client][viewer] = false;
		if (!Mvm_IsHuman(viewer) || Name_InEyes(viewer, client))
		{
			continue;
		}
		float from[3];
		GetClientAbsOrigin(viewer, from);
		g_bNameNear[client][viewer] = GetVectorDistance(at, from, true) <= NAME_RANGE * NAME_RANGE;
	}
}

/** `viewer` watches through the robot's eyes: the name would sit in their view. */
static bool Name_InEyes(int viewer, int client)
{
	return !IsPlayerAlive(viewer)
		&& GetEntProp(viewer, Prop_Send, "m_iObserverMode") == NAME_OBSERVER_IN_EYE
		&& GetEntPropEnt(viewer, Prop_Send, "m_hObserverTarget") == client;
}

public Action Name_Transmit(int entity, int viewer)
{
	int flags = GetEdictFlags(entity);
	if (flags & FL_EDICT_ALWAYS)
	{
		SetEdictFlags(entity, flags ^ FL_EDICT_ALWAYS);
	}
	if (viewer < 1 || viewer > MaxClients || !Titan_EntSlot(entity))
	{
		return Plugin_Handled;
	}
	int client = g_iNameOwner[entity];
	return client > 0 && g_bNameNear[client][viewer] ? Plugin_Continue : Plugin_Handled;
}
