// titan-consumables: start and clean-up of the party and zombie items, in one place.
//
//   Trivia Blitz (#1246)  a chat question for the whole server from trivia_questions.sp,
//                         XP for the first right answer (trivia.sp)
//   Conga Line (#1244)    a forced stock conga taunt others join with !conga, confetti
//                         and capped XP at five dancers (conga.sp)
//   Bounty Balloon (#1247)  a balloon over an enemy's head, XP for who pops it (balloon.sp)
//   Zombie Horde Egg (#887) and Grave Surprise (#1252, armed by nextdeath.sp)  zombies of
//                         titan-seasonal's hordes that fight for the user's team (zombies.sp)

/** Plugin start. */
void PartyItems_Init()
{
	Trivia_Init();
	Potato_Init();
	Conga_Init();
	Balloon_Init();
	Zombies_Init();
	Pinata_Init();
}

void PartyItems_OnMapEnd()
{
	Zombies_OnMapEnd();
	Trivia_OnMapEnd();
	Conga_OnMapEnd();
}

void PartyItems_OnPluginEnd()
{
	Zombies_OnPluginEnd();
	Conga_OnPluginEnd();
	Balloon_RemoveAll();
	Pinata_Remove();
	Potato_RemoveMarker();
	Horsemann_Remove();
	Bridge_OnPluginEnd(); // here, as titan-consumables.sp is at its length limit
}
