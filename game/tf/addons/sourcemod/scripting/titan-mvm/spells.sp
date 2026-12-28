// titan-mvm: spell drops (#883, after Renown's spell_modifiers.inc, AGPL-3.0). On mvm_ maps (not
// Machine Attacks or the other special maps) every titan_mvm_spells_interval seconds of a wave the
// next robot a defender destroys drops a spell book. A defender who touches it holds its spell and
// casts it once with TF2's action key (H) or !spell (spells-cast.sp).
//
// The books are TF2's Halloween pickups, but nobody gets a spellbook and tf_spells_enabled stays
// off: the touch is taken here, so it works all year. At most titan_mvm_spells_live books lie
// around, each for titan_mvm_spells_seconds, and they go when the wave ends. A held spell stays
// until it is cast, the mission is won or the map ends. While Halloween runs this stands aside for
// the season's own spells (titan-seasonal).
//
// The rules are in spells-pure.sp. titan-mvm.sp calls Spells_Init, Spells_OnMapStart,
// Spells_OnMapEnd, Spells_OnPluginEnd, Spells_OnDisconnect and Spells_OnCommand.

#include "spells-pure.sp"

#define SPELLS_MAX_LIVE 6
#define SPELLS_NONE -1
#define SPELLS_SOUND_PICKUP "misc/halloween/spell_pickup.wav"
#define SPELLS_SOUND_PICKUP_RARE "misc/halloween/spell_pickup_rare.wav"

static ConVar g_cvSpells;
static ConVar g_cvSpellsInterval;
static ConVar g_cvSpellsLive;
static ConVar g_cvSpellsSeconds;

static int g_iSpellRef[SPELLS_MAX_LIVE] = { INVALID_ENT_REFERENCE, ... };
static int g_iSpellKind[SPELLS_MAX_LIVE];
static float g_fSpellEnds[SPELLS_MAX_LIVE];
static float g_fSpellsNext;                                 // a robot destroyed from then on drops a book, 0 none
static int g_iSpellHeld[MAXPLAYERS + 1] = { SPELLS_NONE, ... };

void Spells_Init()
{
	g_cvSpells = CreateConVar("titan_mvm_spells", "1", "Spell drops (#883): robots of a wave on mvm_ maps drop a spell book now and then, cast with the action key or !spell (0 off)", _, true, 0.0, true, 1.0);
	g_cvSpellsInterval = CreateConVar("titan_mvm_spells_interval", "75", "Seconds of a wave between two spell books", _, true, 5.0, true, 600.0);
	g_cvSpellsLive = CreateConVar("titan_mvm_spells_live", "3", "Most spell books on the ground at once", _, true, 1.0, true, 6.0); // SPELLS_MAX_LIVE
	g_cvSpellsSeconds = CreateConVar("titan_mvm_spells_seconds", "45", "Seconds a spell book stays on the ground", _, true, 5.0, true, 300.0);
	HookEvent("player_death", Event_SpellsDeath);
	HookEvent("mvm_begin_wave", Event_SpellsWaveBegin, EventHookMode_PostNoCopy);
	HookEvent("mvm_wave_complete", Event_SpellsWaveEnd, EventHookMode_PostNoCopy);
	HookEvent("mvm_wave_failed", Event_SpellsWaveEnd, EventHookMode_PostNoCopy);
	HookEvent("mvm_mission_complete", Event_SpellsMissionWon, EventHookMode_PostNoCopy);
	RegConsoleCmd("sm_spell", Command_Spell, "Cast the spell you picked up from a robot (MvM)");
	CreateTimer(1.0, Timer_Spells, _, TIMER_REPEAT);
	SpellsCast_Init();
}

void Spells_OnMapStart()
{
	Spells_Reset();
	if (!Mvm_MapContains("mvm_"))
	{
		return;
	}
	PrecacheSound(SPELLS_SOUND_PICKUP);
	PrecacheSound(SPELLS_SOUND_PICKUP_RARE);
	SpellsCast_Precache();
}

void Spells_OnMapEnd()
{
	Spells_Reset();
}

void Spells_OnPluginEnd()
{
	Spells_Reset();
}

void Spells_OnDisconnect(int client)
{
	if (client >= 1 && client <= MaxClients)
	{
		g_iSpellHeld[client] = SPELLS_NONE;
		SpellsCast_Forget(client);
	}
}

/** Spells work on this map now. */
bool Spells_Active()
{
	return g_cvSpells.BoolValue && !g_bHalloween && Extras_MapOk();
}

/** The spell the player holds, SPELLS_NONE for none. */
int Spells_Held(int client)
{
	return g_iSpellHeld[client];
}

void Spells_Use(int client)
{
	g_iSpellHeld[client] = SPELLS_NONE;
}

// ---- books ----

public void Event_SpellsWaveBegin(Event event, const char[] name, bool dontBroadcast)
{
	Spells_ClearBooks();
	// The first book comes sooner than the others.
	g_fSpellsNext = Spells_Active() ? GetGameTime() + g_cvSpellsInterval.FloatValue * 0.4 : 0.0;
}

public void Event_SpellsWaveEnd(Event event, const char[] name, bool dontBroadcast)
{
	g_fSpellsNext = 0.0;
	Spells_ClearBooks();
}

public void Event_SpellsMissionWon(Event event, const char[] name, bool dontBroadcast)
{
	Spells_Reset();
}

public void Event_SpellsDeath(Event event, const char[] name, bool dontBroadcast)
{
	float now = GetGameTime();
	if (g_fSpellsNext <= 0.0 || now < g_fSpellsNext)
	{
		return;
	}
	int robot = GetClientOfUserId(event.GetInt("userid"));
	if (!Mods_IsRobot(robot) || Special_IsForced(robot) || !Mods_IsDefender(GetClientOfUserId(event.GetInt("attacker")))
		|| (event.GetInt("death_flags") & TF_DEATHFLAG_DEADRINGER) != 0
		|| !Spells_Drops(now, g_fSpellsNext, Spells_CountBooks(), g_cvSpellsLive.IntValue)
		|| !Spells_Active() || !Extras_WaveRunning())
	{
		return;
	}
	// A book that could not lie here leaves the turn to the next robot.
	if (Spells_DropBook(robot, now))
	{
		g_fSpellsNext = now + g_cvSpellsInterval.FloatValue;
	}
}

static int Spells_CountBooks()
{
	int count = 0;
	for (int slot = 0; slot < SPELLS_MAX_LIVE; slot++)
	{
		if (g_iSpellRef[slot] != INVALID_ENT_REFERENCE)
		{
			count++;
		}
	}
	return count;
}

/** Drops a book where the robot died; false when none could be made there. */
static bool Spells_DropBook(int robot, float now)
{
	int slot = 0;
	while (slot < SPELLS_MAX_LIVE && g_iSpellRef[slot] != INVALID_ENT_REFERENCE)
	{
		slot++;
	}
	if (slot >= SPELLS_MAX_LIVE || !Titan_CanSpawnEntity())
	{
		return false;
	}
	int book = CreateEntityByName("tf_spell_pickup");
	if (!Titan_IsValidEnt(book))
	{
		return false;
	}
	int spell = Spells_Roll(GetRandomInt(0, 99), GetRandomInt(0, 9999));
	float origin[3];
	GetClientAbsOrigin(robot, origin);
	origin[2] += 50.0;
	DispatchKeyValue(book, "tier", Spells_IsRare(spell) ? "1" : "0");
	// The place comes first: TF2 looks for the floor while the book spawns, and deletes a book
	// without one ("fell out of level"). At 0,0,0 many maps have no floor.
	DispatchKeyValueVector(book, "origin", origin);
	if (!DispatchSpawn(book))
	{
		RemoveEntity(book);
		return false;
	}
	if ((GetEntProp(book, Prop_Data, "m_iEFlags") & (1 << 0)) != 0) // EFL_KILLME: deleted while it spawned
	{
		return false;
	}
	TeleportEntity(book, origin, NULL_VECTOR, NULL_VECTOR);
	SDKHook(book, SDKHook_Touch, Spells_OnTouch);
	g_iSpellRef[slot] = EntIndexToEntRef(book);
	g_iSpellKind[slot] = spell;
	g_fSpellEnds[slot] = now + g_cvSpellsSeconds.FloatValue;
	return true;
}

/** The book is ours: TF2 never gives a spellbook charge for it. */
public Action Spells_OnTouch(int book, int client)
{
	if (client < 1 || client > MaxClients || !Extras_IsLiveDefender(client))
	{
		return Plugin_Handled;
	}
	int reference = EntIndexToEntRef(book);
	for (int slot = 0; slot < SPELLS_MAX_LIVE; slot++)
	{
		// A defender who holds a spell leaves the book for the others.
		if (g_iSpellRef[slot] == reference && g_iSpellHeld[client] == SPELLS_NONE)
		{
			Spells_Give(client, g_iSpellKind[slot]);
			Spells_RemoveBook(slot);
			break;
		}
	}
	return Plugin_Handled;
}

static void Spells_Give(int client, int spell)
{
	g_iSpellHeld[client] = spell;
	char name[32];
	Spells_Name(spell, name, sizeof(name));
	EmitSoundToClient(client, Spells_IsRare(spell) ? SPELLS_SOUND_PICKUP_RARE : SPELLS_SOUND_PICKUP);
	Titan_PrintToChat(client, "You hold %s%s%s. Cast it with your action key (H) or !spell.", TITAN_COLOR_GOLD, name, TITAN_COLOR_DEFAULT);
	Titan_PrintHint(client, "%s: cast it with your action key (H) or !spell", name);
}

public Action Timer_Spells(Handle timer)
{
	float now = GetGameTime();
	for (int slot = 0; slot < SPELLS_MAX_LIVE; slot++)
	{
		if (g_iSpellRef[slot] != INVALID_ENT_REFERENCE
			&& (now >= g_fSpellEnds[slot] || EntRefToEntIndex(g_iSpellRef[slot]) == INVALID_ENT_REFERENCE))
		{
			Spells_RemoveBook(slot);
		}
	}
	SpellsCast_Tick(now);
	return Plugin_Continue;
}

static void Spells_RemoveBook(int slot)
{
	int book = EntRefToEntIndex(g_iSpellRef[slot]);
	g_iSpellRef[slot] = INVALID_ENT_REFERENCE;
	if (Titan_IsValidEnt(book))
	{
		AcceptEntityInput(book, "Kill");
	}
}

static void Spells_ClearBooks()
{
	for (int slot = 0; slot < SPELLS_MAX_LIVE; slot++)
	{
		if (g_iSpellRef[slot] != INVALID_ENT_REFERENCE)
		{
			Spells_RemoveBook(slot);
		}
	}
}

static void Spells_Reset()
{
	g_fSpellsNext = 0.0;
	Spells_ClearBooks();
	SpellsCast_Reset();
	for (int client = 1; client <= MaxClients; client++)
	{
		g_iSpellHeld[client] = SPELLS_NONE;
	}
}
