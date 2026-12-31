// pets_tf2: the title over a pet that is an item, and its effect (titantf/titan#1949). A pet has at most one effect:
// its own Unusual one, or the one of its Unusual title, or the small one it was hatched with (item.sp; the website
// decides). The effect is the particle of pet.sp (g_ParticleRef), so it moves, hides and goes as that always did; the
// title is one point_worldtext above the pet, moved with it.
// - Both are extras: they need more free edicts than a pet or a part, and go before them (#909). What could not be made
//   is tried again every few seconds (Timer_Missing).
// - Who is sent them is worked out four times a second, and the transmit hook only reads it. A hidden pet shows
//   neither. A player with Low Performance Mode sees neither, one who hides particle effects only the titles, and
//   nobody more than the nearest TITLES_NEAR and EFFECTS_NEAR. In some Slender rounds only the owner's own (alone.sp).
// - The effects of its hats (hats.sp, #1998) are sent to whom its own is, and its title is above the hats.
// - A copied pet on a disguise has neither (disguise.sp).
// - No title in Slender Fortress (#2746): text in the dark gives a hiding player away. titan-hud has none there either.

#define TITLE_RANGE   1000.0 // units from the eyes of a player
#define TITLE_KEEP    1200.0 // and for one that they see already, so nothing flickers at the edge
#define TITLES_NEAR   8
#define EFFECTS_NEAR  4
#define TITLE_EVERY   0.25   // seconds

static int s_Title[MAXPLAYERS + 1] = { INVALID_ENT_REFERENCE, ... };
static bool s_Effect[MAXPLAYERS + 1];             // the particle of the pet is an effect of this file
static bool s_Unusual[MAXPLAYERS + 1];            // and an Unusual one: it stands upright on a pet that leans or rolls
static float s_EffectHigh[MAXPLAYERS + 1] = { EFFECT_LOW, ... };
static float s_TitleHigh[MAXPLAYERS + 1];
static float s_TitleAt[MAXPLAYERS + 1][3];
static int s_Owner[TITAN_ENTITY_SLOTS];           // whose effect this entity is; below 0: whose title
static bool s_SeesTitle[MAXPLAYERS + 1][MAXPLAYERS + 1];  // [owner][viewer]
static bool s_SeesEffect[MAXPLAYERS + 1][MAXPLAYERS + 1];

/** OnPluginStart. */
void Title_Init()
{
	CreateTimer(TITLE_EVERY, Timer_Titles, _, TIMER_REPEAT);
}

static int Extra(int ref)
{
	return ref == INVALID_ENT_REFERENCE ? -1 : EntRefToEntIndex(ref);
}

bool Title_Allowed()
{
	static ConVar type; // made by titan-server
	if (type == null)
		type = FindConVar("sm_servertype");
	if (type == null)
		return true;
	char name[64];
	type.GetString(name, sizeof(name));
	return StrContains(name, "Slender Fortress", false) == -1;
}

/** Makes the effect and the title that the player's own pet should have and has not, while the server has room. */
void Title_Keep(int client)
{
	if (!Item_Filled(client) || Copy_Type(client) != 0 || Loan_Type(client) > 0 || PetIsHidden(client))
		return;
	int pet = PetEntity(client);
	if (pet == -1)
		return;
	bool effect = !Glow_Paused() && (g_Item[client].unusual != UNUSUAL_NONE || g_Item[client].effect[0] != '\0')
		&& Extra(g_ParticleRef[client]) == -1;
	bool title = g_Item[client].title[0] != '\0' && Extra(s_Title[client]) == -1 && Title_Allowed();
	if ((!effect && !title) || FreeEdicts() <= (g_MvM ? PET_RESERVE_MVM : PET_RESERVE) + 2 * ACT_ROOM)
		return;
	if (effect)
		MakeEffect(client, pet);
	if (title)
		MakeTitle(client, pet);
}

/** Ends the effect of the pet, not its title, and makes it again when it may have one now (glow.sp). */
void Title_Renew(int client)
{
	int effect = s_Effect[client] ? Extra(g_ParticleRef[client]) : -1;
	if (effect <= MaxClients)
		return;
	Titan_EndEffect(effect);
	g_ParticleRef[client] = INVALID_ENT_REFERENCE;
	s_Effect[client] = false;
	Title_Keep(client);
}

/** The pet that is out has another title or effect now. */
void Title_Redo(int client)
{
	DropEffect(client);
	Title_Keep(client);
}

static void MakeEffect(int client, int pet)
{
	int type = PetType(client);
	bool unusual = g_Item[client].unusual != UNUSUAL_NONE;
	if (unusual && Titan_PrecacheParticle(g_Item[client].system) == INVALID_STRING_INDEX)
		return;
	if (unusual)
		MakeParticle(client, pet, g_Item[client].system);
	else
		MakeParticle(client, pet, g_Item[client].effect);
	int effect = Extra(g_ParticleRef[client]);
	if (effect == -1)
		return;
	if (!Titan_EntSlot(effect))
	{
		RemoveEntity(effect);
		g_ParticleRef[client] = INVALID_ENT_REFERENCE;
		return;
	}
	s_Effect[client] = true;
	s_Unusual[client] = unusual;
	s_EffectHigh[client] = EFFECT_LOW;
	if (unusual)
	{
		// Around the letters of its title, or at the top of the pet like the effect of a hat.
		float top = Space_PetTop(type), size = Pet_Size(client), lift = Pet_Lift(client, type);
		float high = g_Item[client].onTitle ? Title_High(top, size) : top * size;
		high = Unusual_Height(Unusual_Offset(g_Item[client].unusual, g_Item[client].system), high,
			g_Item[client].onTitle ? Title_Text(top, size) : 0.0);
		s_EffectHigh[client] = Effect_High(high, lift < 0.0 ? -lift : 0.0);
	}
	Title_Hook(effect, client);
}

static void MakeTitle(int client, int pet)
{
	int type = PetType(client);
	float top = Space_PetTop(type), size = Pet_Size(client), pos[3];
	int colour[4] = { 255, 255, 255, 255 };
	for (int i = 0; i < 3; i++)
		colour[i] = g_Item[client].titleColour[i];
	s_TitleHigh[client] = Title_High(top, size);
	GetEntPropVector(pet, Prop_Data, "m_vecOrigin", pos);
	pos[2] += s_TitleHigh[client] + Rise(client);
	int title = Titan_CreateWorldTextAt(pos, g_Item[client].title, Title_Text(top, size), colour);
	if (title == 0)
		return;
	UsedEdict();
	if (!Titan_EntSlot(title))
	{
		RemoveEntity(title);
		return;
	}
	s_Title[client] = EntIndexToEntRef(title);
	s_TitleAt[client] = pos;
	Title_Hook(title, -client);
}

/** Who is sent this effect is worked out here: over the pet of `owner`, or on a hat of it. Below 0: it is the title. */
void Title_Hook(int entity, int owner)
{
	s_Owner[entity] = owner;
	SDKHook(entity, SDKHook_SetTransmit, Hook_TitleTransmit);
	Titan_LetHookDecide(entity);
}

/** How much higher the title is over a pet with hats (hats.sp), so they do not cover it. */
static float Rise(int client)
{
	float over = Hats_Over(client);
	if (over <= 0.0)
		return 0.0;
	over += Title_Text(Space_PetTop(PetType(client)), Pet_Size(client)) * 0.6 - s_TitleHigh[client];
	return over > 0.0 ? over : 0.0;
}

/** MoveParticle: from the place of the pet to the place of its effect. */
void Title_EffectAt(int client, float pos[3], float ang[3])
{
	pos[2] += s_EffectHigh[client] + (g_Item[client].onTitle ? Rise(client) : 0.0);
	if (s_Unusual[client])
	{
		ang[0] = 0.0;
		ang[2] = 0.0;
	}
}

/** MoveParticle: the pet is at `pos` now. */
void Title_Move(int client, const float pos[3])
{
	int title = Extra(s_Title[client]);
	if (title <= MaxClients)
		return;
	float at[3];
	at = pos;
	at[2] += s_TitleHigh[client] + Rise(client);
	if (GetVectorDistance(at, s_TitleAt[client], true) < 0.01) // a pet that rests sends nothing
		return;
	s_TitleAt[client] = at;
	TeleportEntity(title, at, NULL_VECTOR, NULL_VECTOR);
}

/** The pet went out of sight: its effect and title now too, not at the next Timer_Titles. */
void Title_Unsee(int client)
{
	for (int viewer = 0; viewer <= MaxClients; viewer++)
	{
		s_SeesTitle[client][viewer] = false;
		s_SeesEffect[client][viewer] = false;
	}
	Glow_Forget(client);
}

/** DropEffect: the title goes with the effect. */
void Title_Remove(int client)
{
	int title = Extra(s_Title[client]);
	if (title > MaxClients)
		RemoveEntity(title);
	Title_Forget(client);
}

/** Nothing is over the pet, or the entities are gone with the map. */
void Title_Forget(int client)
{
	s_Title[client] = INVALID_ENT_REFERENCE;
	s_Effect[client] = false;
	s_Unusual[client] = false;
	s_EffectHigh[client] = EFFECT_LOW;
	Title_Unsee(client);
}

/** Which titles and effects each player sees. */
public Action Timer_Titles(Handle timer)
{
	int owners[MAXPLAYERS + 1], count = 0;
	bool titled[MAXPLAYERS + 1], shines[MAXPLAYERS + 1];
	float at[MAXPLAYERS + 1][3];
	for (int owner = 1; owner <= MaxClients; owner++)
	{
		int title = Extra(s_Title[owner]), effect = s_Effect[owner] ? Extra(g_ParticleRef[owner]) : -1;
		bool hats = Hats_Shining(owner);
		int pet = title > MaxClients || effect > MaxClients || hats ? PetEntity(owner) : -1;
		if (pet == -1 || PetIsHidden(owner))
			continue;
		titled[count] = title > MaxClients;
		shines[count] = effect > MaxClients || hats;
		if (titled[count])
			Titan_LetHookDecide(title); // the game may have set it again
		if (effect > MaxClients)
			Titan_LetHookDecide(effect);
		GetEntPropVector(pet, Prop_Data, "m_vecOrigin", at[count]);
		owners[count++] = owner;
	}
	if (count == 0)
		return Plugin_Continue;
	float far[MAXPLAYERS + 1], glow[MAXPLAYERS + 1], eye[3];
	bool sees[MAXPLAYERS + 1], seesGlow[MAXPLAYERS + 1];
	for (int viewer = 1; viewer <= MaxClients; viewer++)
	{
		bool looks = IsClientInGame(viewer) && !IsFakeClient(viewer) && !LowPerf_Is(viewer);
		if (looks)
			GetClientEyePosition(viewer, eye);
		for (int i = 0; i < count; i++)
		{
			sees[i] = s_SeesTitle[owners[i]][viewer];
			seesGlow[i] = s_SeesEffect[owners[i]][viewer];
			float distance = looks && !Alone_Hides(owners[i], viewer) ? GetVectorDistance(at[i], eye, true) : -1.0;
			float range = sees[i] || seesGlow[i] ? TITLE_KEEP : TITLE_RANGE;
			if (distance > range * range)
				distance = -1.0;
			far[i] = titled[i] ? distance : -1.0;
			glow[i] = shines[i] && !LowPerf_NoEffects(viewer) ? distance : -1.0;
		}
		Unusual_Nearest(far, sees, count, TITLES_NEAR);
		Unusual_Nearest(glow, seesGlow, count, EFFECTS_NEAR);
		for (int i = 0; i < count; i++)
		{
			if (s_SeesEffect[owners[i]][viewer] && !seesGlow[i] && IsClientInGame(viewer))
				Glow_Lost(owners[i]);
			s_SeesTitle[owners[i]][viewer] = sees[i];
			s_SeesEffect[owners[i]][viewer] = seesGlow[i];
		}
	}
	Glow_Renew();
	return Plugin_Continue;
}

public Action Hook_TitleTransmit(int entity, int viewer)
{
	Titan_LetHookDecide(entity);
	if (viewer < 1 || viewer > MaxClients || !Titan_EntSlot(entity))
		return Plugin_Handled;
	int owner = s_Owner[entity];
	bool sees = owner < 0 ? s_SeesTitle[-owner][viewer] : s_SeesEffect[owner][viewer];
	return sees ? Plugin_Continue : Plugin_Handled;
}
