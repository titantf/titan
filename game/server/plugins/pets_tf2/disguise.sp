// pets_tf2: the pet on a disguise (titantf/titan#1841, include/titan/disguise.inc). The enemies of a disguised Spy see
// the pet of the player the Spy copies beside them. It takes the slot of the Spy's own pet, which is out of sight then
// anyway, so a disguise adds no entity; their own comes back when the disguise ends.
// Only those enemies are sent it and hear it (Copy_Hook, PetSound): the Spy, their team and spectators see what they
// always saw. It is all show: it brings out no spikes, pops nowhere, builds nothing and no ball of it can be kicked,
// because those would tell the enemy more than a pet, or do something for a team that does not see it.

#include <titan/disguise>

#define COPY_ACTS_OFF (ACT_POP | ACT_SPIKES | ACT_BUILD | ACT_KICK)

static int s_CopyType[MAXPLAYERS + 1]; // the pet that is copied now, 0 = none
static int s_CopySkin[MAXPLAYERS + 1];
static int s_CopyDye[MAXPLAYERS + 1];
static int s_CopyOf[2049]; // whose disguise the pet or part with this entity index belongs to

/** OnPluginStart. */
void Copy_Init()
{
	Titan_DisguiseInit(Copy_Follow, Copy_End);
	CreateTimer(0.5, Timer_Disguise, _, TIMER_REPEAT);
}

public Action Timer_Disguise(Handle timer)
{
	Titan_DisguiseTick();
	return Plugin_Continue;
}

/** Out of sight goes the pet at once, their own or a copied one; a new disguise is read one frame later. */
public void TF2_OnConditionAdded(int client, TFCond condition)
{
	if (Titan_HidesCondition(condition) && PetUnseen(client))
		PetHideNow(client);
	Titan_DisguiseOnCondition(client, condition, true);
}

public void TF2_OnConditionRemoved(int client, TFCond condition)
{
	Titan_DisguiseOnCondition(client, condition, false);
}

/** A new disguise (`first`), or a target who may have changed their pet. */
void Copy_Follow(int spy, int target, bool first)
{
	int type = OwnPet(target);
	bool own = type > 0 && Loan_Type(target) == 0; // a pet on loan has the plain look of its species
	int skin = own ? g_Skin[target] : 0, dye = own ? g_Dye[target] : 0;
	PetItem look; // the item in the target's Pet slot (item.sp); the copy has its looks, not its name, effect or perks
	if (own && Item_Filled(target))
		look = g_Item[target];
	if (type != s_CopyType[spy] || skin != s_CopySkin[spy] || dye != s_CopyDye[spy] || !Item_Same(look, g_CopyItem[spy]))
	{
		KillPet(spy, false); // without a pet to copy their own comes back by itself, unseen (Timer_Missing)
		s_CopyType[spy] = type;
		s_CopySkin[spy] = skin;
		s_CopyDye[spy] = dye;
		g_CopyItem[spy] = look;
		if (type > 0 && IsPlayerAlive(spy) && GetClientTeam(spy) >= 2)
			SpawnPet(spy);
	}
	if (first && type > 0)
		LogMessage("[pets] Disguise: %N copies the pet of %N for the enemy team: pet %d (%s), skin %d, dye %d", spy, target,
			type, g_Pet[type].name, skin, dye);
}

/** The disguise is gone, and the copied pet with it. */
void Copy_End(int spy)
{
	if (s_CopyType[spy] == 0)
		return;
	KillPet(spy, false);
	s_CopyType[spy] = 0;
	s_CopySkin[spy] = 0;
	s_CopyDye[spy] = 0;
	PetItem none;
	g_CopyItem[spy] = none;
	RequestFrame(Frame_OwnPet, GetClientUserId(spy)); // not now: a new disguise may be copied right after
}

public void Frame_OwnPet(int userid)
{
	int client = GetClientOfUserId(userid);
	if (client > 0 && IsClientInGame(client) && IsPlayerAlive(client) && GetClientTeam(client) >= 2
		&& s_CopyType[client] == 0 && PetEntity(client) == -1)
		SpawnPet(client, true);
}

/** The pet a disguise of the player copies now, or 0. */
int Copy_Type(int client)
{
	return s_CopyType[client];
}

int Copy_Skin(int client)
{
	if (s_CopyType[client] != 0)
		return s_CopySkin[client];
	return Loan_Type(client) > 0 ? 0 : g_Skin[client];
}

int Copy_Dye(int client)
{
	if (s_CopyType[client] != 0)
		return s_CopyDye[client];
	return Loan_Type(client) > 0 ? DYE_NONE : g_Dye[client];
}

/** The team whose colors the pet of this player has. */
int Copy_Team(int client)
{
	return s_CopyType[client] != 0 ? GetEntProp(client, Prop_Send, "m_nDisguiseTeam") : GetClientTeam(client);
}

/** Whose health, class and clothes the pet shows: the player themselves, or the one they copy; 0 when that one is dead or gone. */
int Copy_Who(int client)
{
	if (s_CopyType[client] == 0)
		return client;
	int target = Titan_DisguiseTarget(client);
	return target != 0 && IsPlayerAlive(target) ? target : 0;
}

/** What the pet that is out does by itself. */
int Copy_Acts(int client, int type)
{
	return s_CopyType[client] != 0 ? g_Pet[type].acts & ~COPY_ACTS_OFF : g_Pet[type].acts;
}

/** Nobody may see the pet of this player now. */
bool PetUnseen(int client)
{
	return s_CopyType[client] != 0 ? !Titan_ShowsDisguise(client) : Titan_IsHidden(client);
}

/** Every new pet and part: a copied one is sent to the enemy team only. */
void Copy_Hook(int client, int entity)
{
	if (s_CopyType[client] == 0 || entity <= MaxClients || entity >= sizeof s_CopyOf)
		return;
	s_CopyOf[entity] = client;
	SDKHook(entity, SDKHook_SetTransmit, Hook_CopyTransmit);
}

public Action Hook_CopyTransmit(int entity, int viewer)
{
	Titan_LetHookDecide(entity);
	return Copy_Sees(s_CopyOf[entity], viewer) ? Plugin_Continue : Plugin_Handled;
}

static bool Copy_Sees(int spy, int viewer)
{
	return viewer > 0 && viewer <= MaxClients && IsClientInGame(viewer) && IsClientInGame(spy)
		&& Titan_ShowsDisguise(spy) && Titan_DisguiseSentTo(spy, viewer);
}

/** The players who see the copied pet of `spy`, and how many. */
int Copy_Viewers(int spy, int viewers[MAXPLAYERS + 1])
{
	int count = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i) && !IsFakeClient(i) && Copy_Sees(spy, i))
			viewers[count++] = i;
	}
	return count;
}

/** The players who may see the pet of `client`, and how many: all, those a disguise is for, or in some rounds not all (alone.sp). */
int Pet_Viewers(int client, int viewers[MAXPLAYERS + 1])
{
	if (s_CopyType[client] != 0)
		return Copy_Viewers(client, viewers);
	int count = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i) && !Alone_Hides(client, i))
			viewers[count++] = i;
	}
	return count;
}

/** A sound of the pet, for whoever can see it. */
void PetSound(int client, const char[] sound, const float pos[3], int pet, float volume, int pitch)
{
	if (s_CopyType[client] == 0 && !Alone_On())
	{
		EmitAmbientSound(sound, pos, pet, _, _, volume, pitch);
		return;
	}
	int viewers[MAXPLAYERS + 1];
	int count = Pet_Viewers(client, viewers);
	if (count > 0)
		EmitSound(viewers, count, sound, pet, _, _, _, volume, pitch, _, pos);
}
