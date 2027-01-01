// titan-merchants: what floats over his head (#6847): his name in his own
// colour, what he has for you, and close by how to open his menu. Three
// point_worldtext on his prop, so they come and go with him.
//
// One text looks the same to everybody, so it cannot name a player's own key:
// the hint does that (talk.sp).

#define SIGN_NAME 0
#define SIGN_ROLE 1
#define SIGN_HOW 2
#define SIGN_ROOM 40 // free entities to leave for others, on top of the usual reserve

static const float s_Height[MERCHANT_SIGN_PARTS] = { 107.0, 98.0, 91.0 }; // above his feet; the bubble starts at TALK_HEAD
static const float s_Size[MERCHANT_SIGN_PARTS] = { 10.0, 7.5, 5.0 };
static const int s_NameColor[MERCHANT_COUNT][4] =
{
	{ 255, 176, 64, 255 },  // the Quartermaster: brass
	{ 236, 112, 128, 255 }, // the Broker: wine
	{ 150, 214, 110, 255 }, // the Handler: bush green
};
static const int s_RoleColor[4] = { 255, 255, 255, 255 };
static const int s_HowColor[4] = { 214, 206, 188, 255 };

static int s_Slot[TITAN_ENTITY_SLOTS];                 // merchant * MERCHANT_SIGN_PARTS + part, of a text
static int s_Reads[MERCHANT_COUNT][MAXPLAYERS + 1];    // how many parts this player gets

/** His texts on a prop that was just made. Returns how many hang there. */
int Sign_Hang(int who, int prop)
{
	int hung;
	for (int part = 0; part < MERCHANT_SIGN_PARTS; part++)
	{
		if (!Titan_EntityRoom(TITAN_ENTITY_RESERVE + SIGN_ROOM))
		{
			break;
		}
		int text = Sign_Text(who, prop, part);
		if (text == 0)
		{
			break;
		}
		if (!Titan_EntSlot(text))
		{
			RemoveEntity(text);
			break;
		}
		s_Slot[text] = who * MERCHANT_SIGN_PARTS + part;
		SDKHook(text, SDKHook_SetTransmit, Sign_Transmit);
		hung++;
	}
	Sign_Watch(who);
	return hung;
}

static int Sign_Text(int who, int prop, int part)
{
	switch (part)
	{
		case SIGN_NAME:
		{
			return Titan_CreateWorldText(prop, g_sMerchantName[who], s_Height[part], s_Size[part], s_NameColor[who], .roomKnown = true);
		}
		case SIGN_ROLE:
		{
			return Titan_CreateWorldText(prop, g_sMerchantSign[who], s_Height[part], s_Size[part], s_RoleColor, .roomKnown = true);
		}
	}
	return Titan_CreateWorldText(prop, "Look at him and call for a Medic", s_Height[part], s_Size[part], s_HowColor, .roomKnown = true);
}

/** Who is near enough to read them; the transmit hook only looks it up. Spectators read them too. */
void Sign_Watch(int who)
{
	float face[3], eyes[3];
	face = g_Merchant[who].at;
	face[2] += 64.0;
	for (int viewer = 1; viewer <= MaxClients; viewer++)
	{
		s_Reads[who][viewer] = 0;
		if (Titan_IsValidClient(viewer, false))
		{
			GetClientEyePosition(viewer, eyes);
			s_Reads[who][viewer] = Merchants_SignParts(GetVectorDistance(eyes, face));
		}
	}
}

public Action Sign_Transmit(int entity, int viewer)
{
	int flags = GetEdictFlags(entity);
	if (flags & FL_EDICT_ALWAYS)
	{
		SetEdictFlags(entity, flags ^ FL_EDICT_ALWAYS);
	}
	if (viewer < 1 || viewer > MaxClients || entity >= TITAN_ENTITY_SLOTS)
	{
		return Plugin_Handled;
	}
	int part = s_Slot[entity] % MERCHANT_SIGN_PARTS;
	return part < s_Reads[s_Slot[entity] / MERCHANT_SIGN_PARTS][viewer] ? Plugin_Continue : Plugin_Handled;
}
