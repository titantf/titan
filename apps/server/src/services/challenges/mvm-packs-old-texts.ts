// Texts of MvM steps that were rewritten after the sets were made (#1741), by
// `Challenge.stepKey`. ./mvm-packs.ts gives a step that still has its old text
// the catalogue's new one; a text staff wrote stays.
export const OLD_STEP_TEXTS: ReadonlyMap<string, string> = new Map([
	[
		"ma/ep1/bare_knuckle_boss",
		"Land the final blow on the Giant Soldier Boss with a melee weapon.",
	],
	[
		"ma/ep1/blade_bearers",
		"Every RED player picks up the sword on Spy's secret route before the boss falls.",
	],
	["ma/ep1/disarm_the_demoknights", "Get 10 melee kills on Demoknights."],
	[
		"ma/ep1/spys_secret_way",
		"Open Spy's secret button, then win without killing the boss.",
	],
	["ma/ep10/clean_sweep", "Finish the map without losing a wave."],
	["ma/ep10/mind_the_fan", "Finish the map with nobody killed by the fan."],
	["ma/ep10b/back_door", "Find the secret back door."],
	["ma/ep10b/hex_the_keeper", "Kill the Keeper with a spell."],
	[
		"ma/ep10b/seven_channels",
		"Clear all seven levels without using the secret.",
	],
	["ma/ep11/garbage_day", "Finish the map without the lost relay ever firing."],
	[
		"ma/ep11/no_port_hopping",
		"Beat Tinke Soldier within 60 seconds of it spawning.",
	],
	["ma/ep11/titan_slayer", "Kill 3 Titans."],
	["ma/ep12/clean_sweep", "Finish the map without losing a wave."],
	[
		"ma/ep12/repo_man",
		"Fill the final counter within 10 minutes of the wave starting.",
	],
	["ma/ep12b1/convoy", "4 or more RED players reach the finish together."],
	["ma/ep12b1/party_of_six", "Fill the April Fools counter."],
	["ma/ep12b2/beat_the_clock", "Finish within 3 minutes of the start."],
	["ma/ep12b2/clean_sweep", "Finish the map without losing a wave."],
	["ma/ep12b3/everyone_is_here", "Every RED player touches the finish."],
	[
		"ma/ep12b3/lumberjack_proof",
		"Finish the map with nobody killed by a tree.",
	],
	[
		"ma/ep13/bridge_burner",
		"Beat all 4 Maha forms within 8 minutes of the boss fight starting.",
	],
	[
		"ma/ep13/fight_fire_with_fire",
		"Finish Maha's last form with the Phlogistinator or the Manmelter.",
	],
	[
		"ma/ep13/stay_grounded",
		"No RED deaths from Maha's second death to the third.",
	],
	["ma/ep14/bad_luck", "Kill 10 Luck or Bad robots."],
	["ma/ep14/clean_sweep", "Finish the map without losing a wave."],
	["ma/ep14/untouchable", "Finish the map with no RED deaths."],
	["ma/ep15/champions_rules", "Finish Champion(Reaper) with a melee weapon."],
	[
		"ma/ep15/convoy_breaker",
		"Destroy the last convoy tank before any tank drops its bomb.",
	],
	["ma/ep15/reaper_hunt", "Kill 4 different Reapers."],
	["ma/ep16/clean_sweep", "Finish the map without losing a wave."],
	["ma/ep16/untouchable", "Finish the map with no RED deaths."],
	["ma/ep16b/clean_sweep", "Finish the map without losing a wave."],
	["ma/ep16b/reaper_reunion", "Kill one of each Reaper clone."],
	["ma/ep16b/untouchable", "Finish the map with no RED deaths."],
	[
		"ma/ep2/outrun_the_tank",
		"Break the stone wall with nobody crushed by the tank.",
	],
	[
		"ma/ep2/perfect_laser_code",
		"Open the laser gate without touching a wrong control.",
	],
	[
		"ma/ep2/sap_dont_sneak",
		"Destroy all 5 sentries before reaching the sentry room.",
	],
	[
		"ma/ep2/untouched_generator",
		"Charge the generator without the robots ever starting a capture.",
	],
	["ma/ep3/car_crusher", "Break all 3 cars before the missile."],
	["ma/ep3/giant_slayers", "Kill 4 giants."],
	["ma/ep3/missile_sprint", "Shoot down the missile before any giant spawns."],
	["ma/ep4/code_breaker", "Crack the third control code with no wrong answer."],
	[
		"ma/ep4/power_trio",
		"Take all 3 controls within 90 seconds of mission 3 starting.",
	],
	["ma/ep4/reap_the_reaper", "Finish mission 2's Reaper with no RED deaths."],
	[
		"ma/ep4/strike_out_jakete",
		"Beat Jakete within 4 minutes of mission 4 starting.",
	],
	["ma/ep5/lights_out", "Break the light with nobody killed by the sparks."],
	[
		"ma/ep5/pyro_twins",
		"Kill both Pyro bosses within 30 seconds of stopping the drill.",
	],
	[
		"ma/ep5/safe_descent",
		"No RED deaths from the descent's start to the crash.",
	],
	[
		"ma/ep5/spelunker",
		"Find the hidden trigger, set off the hidden bomb and press the hidden button before the finish.",
	],
	[
		"ma/ep6/bomb_squad",
		"Break the bomb within 30 seconds of the last boss phase.",
	],
	[
		"ma/ep6/escape_artist",
		"Reach the escape platform before the countdown runs out.",
	],
	["ma/ep6/samurai_duel", "Kill Bannai with the Half-Zatoichi."],
	[
		"ma/ep6/survive_the_finale",
		"No RED deaths between the third and fourth boss phases.",
	],
	[
		"ma/ep7/demolition_run",
		"Place all 3 dynamite within 60 seconds of finding them.",
	],
	["ma/ep7/giant_gauntlet", "Pass the final trial with at most 3 RED deaths."],
	["ma/ep7/out_snipe_duvada", "Finish Duvada with a headshot."],
	["ma/ep8/iron_gate", "Reach the finale without the tank relay ever firing."],
	["ma/ep8/reapers_gauntlet", "Beat all 4 Spencer phases with no RED deaths."],
	["ma/ep8/upgrade_recall", "Kill 8 Upgraded robots."],
	["ma/ep9/everyone_lands", "Every living RED player reaches the final area."],
	[
		"ma/ep9/never_wiped",
		"Reach the final area without the robots ever winning.",
	],
	["wave30/adv_ep1/finish", "Finish all 30 waves, from wave 1."],
	["wave30/adv_ep1/giant_hunter", "Kill 40 giants."],
	[
		"wave30/adv_ep1/iron_wall",
		"Finish all 30 waves from wave 1 without a failed wave.",
	],
	["wave30/adv_ep2/finish", "Finish all 30 waves, from wave 1."],
	["wave30/adv_ep2/giant_hunter", "Kill 40 giants."],
	[
		"wave30/adv_ep2/iron_wall",
		"Finish all 30 waves from wave 1 without a failed wave.",
	],
	["wave30/adv_ep3/finish", "Finish all 30 waves, from wave 1."],
	["wave30/adv_ep3/giant_hunter", "Kill 40 giants."],
	[
		"wave30/adv_ep3/iron_wall",
		"Finish all 30 waves from wave 1 without a failed wave.",
	],
	["wave30/adv_ep4/finish", "Finish all 30 waves, from wave 1."],
	["wave30/adv_ep4/giant_hunter", "Kill 40 giants."],
	[
		"wave30/adv_ep4/iron_wall",
		"Finish all 30 waves from wave 1 without a failed wave.",
	],
	["wave30/adv_ep5/finish", "Finish all 30 waves, from wave 1."],
	["wave30/adv_ep5/giant_hunter", "Kill 40 giants."],
	[
		"wave30/adv_ep5/iron_wall",
		"Finish all 30 waves from wave 1 without a failed wave.",
	],
	["wave30/milestones/wave_10", "Reach wave 10 from wave 1."],
	["wave30/milestones/wave_20", "Reach wave 20 from wave 1."],
	["wave30/milestones/wave_30", "Reach wave 30 from wave 1."],
	["wave30/on_titan/finish", "Finish all 30 waves, from wave 1."],
	["wave30/on_titan/giant_hunter", "Kill 40 giants."],
	[
		"wave30/on_titan/iron_wall",
		"Finish all 30 waves from wave 1 without a failed wave.",
	],
]);

/**
 * The maps a set's steps counted on before more were added (#2444), by
 * `ChallengeSet.seasonKey`. Steps that still have them get the mission's now.
 */
export const OLD_SET_MAPS: ReadonlyMap<string, readonly string[]> = new Map([
	["wave30-milestones", ["mvm_adventure_of_30wave_", "mvm_on_titan"]],
]);
