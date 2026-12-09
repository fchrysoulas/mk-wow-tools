# MK WoW Tools

**v0.7.2 · Foundry VTT module · D&D 5e 6.0.6+ on Foundry v14.367+ (v14 series)**

Track damage and healing threat for each enemy in combat. Players see a **Classic target meter** for one enemy. GMs see an **Encounter overview** with the next target for each enemy and expandable party standings.

## Install and start

1. In Foundry Setup, open **Add-on Modules → Install Module**, paste the [manifest URL](https://github.com/fchrysoulas/mk-wow-tools/releases/latest/download/module.json) into **Manifest URL**, and click **Install**. Enable **MK WoW Tools** in the D&D 5e world's **Manage Modules** dialog.
2. Add party tokens and hostile enemies to the encounter and click **Start Combat**. Threat tracking starts on the first turn. GMs see the Encounter overview and players see their Classic meters automatically. To skip a fight, open **Active encounter threat** before starting and choose **Keep tracking off for this encounter**. During combat the active GM can pause or resume tracking in the same panel. Each new encounter gets its own choice. [Foundry combat start](https://foundryvtt.com/api/v14/functions/hookEvents.combatStart.html)
3. Use the GM management controls to select a combatant and toggle **Tank mode** for a Warrior in Defensive Stance or a Death Knight in Blood Presence. In the enemy controls, set **Witnesses heals** according to whether the enemy can perceive the heal and its source. Newly added hostile combatants start with zero scores and witnessing enabled.
4. Apply the damage or heal from its D&D 5e chat card to the intended token. Scores update after the HP change. The player panel shows enemies visible on that player’s canvas and combat tracker. Foundry stores scores by combatant ID on the Combat document.

## Read the threat bars

**Combat window.** The GM’s Encounter overview and each player’s Classic meter open when tracked combat starts. Enabling tracking mid-fight also opens both views. Anyone joining a tracked fight sees their own view immediately. Ending combat or disabling tracking closes both views. You can dismiss your window for the fight and reopen it from **Combat Tracker → Active encounter threat**. [Foundry combat controls](https://foundryvtt.com/article/combat/)

**Initiative order.** Click a visible enemy’s name or portrait in the Combat Tracker to inspect its threat. Players see that enemy in the Classic meter. GMs see its standings expanded in the Encounter overview. Clicking an enemy also reopens a dismissed meter. The selection is local to you and preserves your attack targets.

**Players.** Target the boss or an add on the canvas. The Classic meter follows your most recently targeted visible enemy in the encounter, including when you open it with a target already selected. If you remove that target, the meter follows the most recent remaining enemy. With no eligible target it keeps the last visible enemy you inspected. You can still use the dropdown to inspect another enemy until your enemy target changes. This leaves your attack targets selected. [Foundry targeting hook](https://foundryvtt.com/api/v14/functions/hookEvents.targetToken.html)

Each row shows rank, combatant, threat points and percentage of the highest visible score for that enemy. Your characters carry a **You** label. Two characters tied for first can both show 100%.

**GMs.** Read the boss and adds’ next targets in the overview. Expand an enemy to see its bars. The active GM can correct threat, change a target override or adjust which enemies witness healing. Multiclass characters can use a preferred class color in the GM controls. Pets and unrecognized classes use neutral bars.

**Next attack.** A Warrior with 34 points can Taunt an enemy whose Rogue has 40. The Rogue’s bar stays at 100% and the Warrior’s at 85%, while the target line shows the Warrior and the Taunt. After the attack the meter returns to the current threat prediction or GM override. A hidden target reads **Target unknown** for a player who cannot see it.

## Give a character Taunt

1. Open **Compendium Packs → Taunt Abilities** under **MK WoW Tools**. Drag **Taunt** onto the character’s sheet. Any class can receive it. You can rename the character’s copy for a class-specific ability. [Foundry items](https://foundryvtt.com/article/items/)
2. On that character’s turn in a tracked encounter, target one hostile combatant on the canvas. Use **Taunt** from the sheet’s **Features** as your **Bonus Action**.
3. The active GM confirms the Bonus Action against that visible enemy. Its next attack roll targets the taunter if legal. Taunt adds zero threat. After the attack, the enemy resumes its current threat target or standing GM override. An unused effect expires at the start of the taunter’s next turn.

Roll Multiattack swings individually with the native D&D 5e Attack activity. A hit or miss spends the effect, including an attack against someone else when the taunter is out of reach. Canceling the roll preserves it. For a Reaction or uncertain reach, the GM adjudicates whether the attack can target the taunter. After a free-form attack, use **Spend Taunt after manual roll** in the GM overview.

**Upgrading from v0.6.4 or earlier.** Give the feat to each character who should have Taunt. An old hotbar shortcut can be removed from its slot. Players now use the feature on their sheets.

## Scoring and corrections

Each conscious enemy in a tracked encounter shows its predicted target above its token, with a crosshair beside the target name, for example **Thrall**. The caption follows the highest threat among conscious party members on the enemy's scene and updates when threat changes. An established leader keeps a positive tie. A fresh enemy displays **No threat yet** until someone earns points. **Threat tied** means the GM has a tie to resolve. Players see **Target unknown** when the selected target is concealed from them.

The GM can change **Game Settings → Configure Settings → MK WoW Tools → Overhead target font**. Choose **Foundry canvas default** or a loaded Foundry font. The choice applies to everyone in the world and updates captions immediately.

When a conscious enemy starts its turn in a tracked encounter on the active GM's canvas, Foundry targets the token named in the caption for that GM. If the enemy has no resolved target, the GM's previous target selection clears. Each player keeps their own targets. The GM can retarget freely during the turn and still chooses when to roll an attack.

For an unreachable target or a scripted attack, the active GM can set the enemy's **Overhead target** in the threat panel before its turn. The turn-start selection honors that override. Select **Automatic (threat)** when ordinary targeting resumes.

| [HOMEBREW] Event | Result |
|---|---|
| Damage applied by a participating character or player-owned pet to a hostile combatant | Add the damage suffered to that enemy's list. Tank mode doubles the source's damage threat. |
| Healing applied to a participating ally or self | Add half the HP actually restored, rounded down, to the healer's score with each participating, undefeated enemy marked as a witness. Healing several targets with the same roll shares the rounding for that pulse. Temporary HP grants and overhealing earn zero. |
| Manual entry | Choose the source, amount and affected enemies. Enter damage after reductions or total HP restored by one pulse. **Adjust threat** takes signed points and keeps the result at zero or higher. |

Use a fresh roll card for each separate healing pulse. Apply a single multi-target pulse from the same card to all its recipients. Use manual entry for direct sheet edits, external automation without a supported origin, or an effect adjudicated at the table. Use **Adjust threat** to correct an undo or an incorrectly credited effect. Different copies of the same creature stay separate through their combatant IDs. If a linked actor appears more than once and Foundry supplies only the actor identity, use manual entry for that application. A primary GM must be connected to save events. Scores persist across reloads and pausing encounter tracking. Ending and deleting the Combat discards its ledger.

## Check in a test world

Put a Warrior, Priest and two tokens of the same hostile creature in combat. Start combat and turn on tank mode for the Warrior. Apply 7 damage to the first creature from the Warrior's card. Its Warrior row should read **14**, while the second creature's row reads **0**. Apply a heal from the Priest's card to an ally missing only 5 HP. A heal that fills those 5 HP gives the Priest **2** with each witness. Disable witnessing on the second creature and apply a fresh 4-HP heal. The Priest should now have **4** with the first creature and **2** with the second. Reload the player view and check that the same standings appear.

Run the module's Node regression tests from this folder with `node --test`. The native apply workflow was checked against the D&D 5e 6.0.6 and 6.1.1 source. In an isolated Foundry v14.370 world using D&D 5e 6.0.6, GM and player clients displayed independent captions for one boss and two adds. Checks covered a GM override, a concealed target, a hidden add and disabling tracking. [Module manifest](module.json) · [D&D 5e 6.1.1 damage application](https://github.com/foundryvtt/dnd5e/blob/release-6.1.1/module/documents/actor/actor.mjs)
