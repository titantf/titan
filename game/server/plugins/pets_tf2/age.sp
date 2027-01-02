// pets_tf2: the gender, the age and the birthday of a pet that is an item (titantf/titan#2017). The website decides all
// of it; this file only shows it. For its first days a pet is a baby and a fifth smaller (Item_Baby). When that time is
// over it grows here, without waiting for the website. On its birthday confetti falls over it now and then.
// A pet without these values looks as it always did, and the menus leave them out.

#define DAY       86400
#define CONFETTI  "bday_confetti"

enum { GENDER_NONE, GENDER_FEMALE, GENDER_MALE };
static const char s_Gender[][] = { "", "female", "male" }; // in the order of GENDER_*

/** ReadSlot: the values of the pet in the slot. */
void Age_Read(int client, PetItem item)
{
	char text[16];
	if (TitanAPI_GetString(client, ITEM_PET ... "gender", text, sizeof text))
		item.gender = Age_Gender(text);
	TitanAPI_GetInt(client, ITEM_PET ... "born", item.born);
	TitanAPI_GetInt(client, ITEM_PET ... "grownAt", item.grownAt);
	TitanAPI_GetBool(client, ITEM_PET ... "birthday", item.birthday);
	item.baby = item.grownAt > GetTime();
}

/** GENDER_NONE for a word this version does not know. */
int Age_Gender(const char[] text)
{
	for (int i = GENDER_FEMALE; i <= GENDER_MALE; i++)
	{
		if (StrEqual(text, s_Gender[i]))
			return i;
	}
	return GENDER_NONE;
}

/** "female", "male baby", "baby", or nothing. */
void Age_Kind(int gender, bool baby, char[] text, int maxlength)
{
	FormatEx(text, maxlength, "%s%s%s", s_Gender[gender], gender != GENDER_NONE && baby ? " " : "", baby ? "baby" : "");
}

/** "hatched today", "1 day old", "12 days old", "2 years old". Days are those of the calendar (UTC), as on the website. */
static void Words(int born, char[] text, int maxlength)
{
	int from = born / DAY, today = GetTime() / DAY, days = today - from, years = Age_Years(from, today);
	if (years > 0)
		FormatEx(text, maxlength, "%d year%s old", years, years == 1 ? "" : "s");
	else if (days > 0)
		FormatEx(text, maxlength, "%d day%s old", days, days == 1 ? "" : "s");
	else
		strcopy(text, maxlength, "hatched today");
}

/** "female, 12 days old"; false and nothing when the website did not say. */
bool Age_Line(PetItem item, char[] text, int maxlength)
{
	char kind[16], words[24];
	Age_Kind(item.gender, item.baby, kind, sizeof kind);
	if (item.born > 0)
		Words(item.born, words, sizeof words);
	FormatEx(text, maxlength, "%s%s%s", kind, kind[0] != '\0' && words[0] != '\0' ? ", " : "", words);
	return text[0] != '\0';
}

/** Age_Line with a capital, for the menus. */
bool Age_Title(int client, char[] text, int maxlength)
{
	if (!Age_Line(g_Item[client], text, maxlength))
		return false;
	text[0] = CharToUpper(text[0]);
	return true;
}

/** Timer_Missing: a baby whose time is over comes back at its full size. */
void Age_Grow(int client)
{
	if (!g_Item[client].baby || g_Item[client].grownAt > GetTime())
		return;
	Item_Read(client);
	if (g_Item[client].baby || !Item_Filled(client)) // the website can't be read now: tried again
		return;
	char name[NAME_LEN];
	Pet_Name(client, name, sizeof name);
	PrintToChat(client, TITAN_PLAIN ... "%s is grown up now.", name);
}

bool Age_Birthday(int client)
{
	return g_Item[client].filled && g_Item[client].birthday && Copy_Type(client) == 0 && Loan_Type(client) == 0;
}

/** Confetti over the pet at `pos` on its birthday, for everyone who has not switched particle effects off. */
void Age_Party(int client, const float pos[3])
{
	int type = PetType(client);
	if (type == 0 || !Age_Birthday(client) || Titan_PrecacheParticle(CONFETTI) == INVALID_STRING_INDEX)
		return;
	int viewers[MAXPLAYERS + 1], count = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i) && !IsFakeClient(i) && !LowPerf_Is(i) && !LowPerf_NoEffects(i) && !Alone_Hides(client, i))
			viewers[count++] = i;
	}
	float at[3];
	at = pos;
	at[2] += Space_PetTop(type) * Pet_Size(client);
	ParticleTo(CONFETTI, at, viewers, count);
}
