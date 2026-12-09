# MK WoW Tools

**v0.5.0 · Foundry VTT module · D&D 5e 6.0.6+ on Foundry v14.367+ (v14 series)**

Track damage and healing threat during a combat. Each hostile combatant has a separate table of characters and player-owned pets. Players see their own entries marked, each score, its rank and its percentage of the highest visible score. Equal scores share a rank. The GM chooses the actual target, including ties, reach, Taunt and encounter-specific tactics.

## Install and start

1. In Foundry Setup, open **Add-on Modules → Install Module**, paste the [manifest URL](https://github.com/fchrysoulas/mk-wow-tools/releases/latest/download/module.json) into **Manifest URL**, and click **Install**. Enable **MK WoW Tools** in the D&D 5e world's **Manage Modules** dialog.
2. Add party tokens and hostile enemy tokens to the same combat and start it. Open **Active encounter threat** in the Combat Tracker. As the active GM, select **Enable encounter threat**. Players can open the same panel to follow their standings.
3. Use the combatant selector and **Tank mode** for a Warrior in Defensive Stance or a Death Knight in Blood Presence. Toggle it as the character changes stance. In each enemy's table, set **Witnesses heals** according to whether the enemy can perceive the heal and its source. Newly added hostile combatants start with zero scores and witnessing enabled.
4. Apply the damage or heal from its D&D 5e chat card to the intended token. Scores update after the HP change. The player panel shows enemies visible on that player’s canvas and combat tracker. Foundry stores scores by combatant ID on the Combat document.

## Player macro for Taunt

Any class can use **Taunt** to record a class ability that redirects an enemy’s next attack. The ability can come from the character sheet or a feature your GM handles at the table.

1. With encounter threat enabled, open **Active encounter threat** in the Combat Tracker and click **Add Taunt to hotbar**. An existing stock **Warrior Taunt** macro keeps its hotbar slot.
2. Resolve your ability using its own timing, range, cost, save and recharge. If it succeeds, select your token, target the affected enemy and click **Taunt**. Choose the class ability option and optionally enter its name. For example, a Death Knight who succeeds with **Dark Command** can type `/mk-taunt Dark Command` directly in chat.
3. The active GM confirms the redirect. The enemy’s caption now shows your character. Its next attack roll must target you if legal from its position. A hit or miss spends the effect, including an attack against someone else when you are out of reach. Canceling the roll preserves the effect. An unused redirect expires at the start of your next turn.

**Warrior Taunt** also has an automated option. On your Warrior’s turn, select that option or type `/mk-taunt --warrior` before rolling the save. The GM confirms Warrior 3, defensive training, Defensive Stance, an available Bonus Action and a perceiving enemy within 30 feet. Foundry rolls the enemy’s Wisdom save against **8 + Proficiency Bonus + Strength modifier**. After either outcome, Warrior Taunt recharges at the start of the Warrior’s second subsequent turn.

Taunt adds zero threat. After the attack, the enemy returns to its current threat leader or standing GM target override. Roll Multiattack swings individually with the native D&D 5e Attack activity. For a Reaction or uncertain reach, the GM adjudicates whether that attack can target the taunter. For free-form dice or an attack that bypasses the native activity, click **Spend Taunt after manual roll** in that enemy’s threat table after the roll.

Existing script macros can open the same chooser.

```js
await game.modules.get("mk-wow-tools").api.taunt();
```

## Scoring and corrections

Each conscious enemy in a tracked encounter shows its predicted target above its token, for example **Target: Thrall**. The caption follows the highest threat among conscious party members on the enemy's scene and updates when threat changes. An established leader keeps a positive tie. A fresh enemy displays **No threat yet** until someone earns points. **Threat tied** means the GM has a tie to resolve. Players see **Target unknown** when the selected target is concealed from them.

When a conscious enemy starts its turn in a tracked encounter on the active GM's canvas, Foundry targets the token named in the caption for that GM. If the enemy has no resolved target, the GM's previous target selection clears. Each player keeps their own targets. The GM can retarget freely during the turn and still chooses when to roll an attack.

For an unreachable target or a scripted attack, the active GM can set the enemy's **Overhead target** in the threat panel before its turn. The turn-start selection honors that override. Select **Automatic (threat)** when ordinary targeting resumes.

| [HOMEBREW] Event | Result |
|---|---|
| Damage applied by a participating character or player-owned pet to a hostile combatant | Add the damage suffered to that enemy's list. Tank mode doubles the source's damage threat. |
| Healing applied to a participating ally or self | Add half the HP actually restored, rounded down, to the healer's score with each participating, undefeated enemy marked as a witness. Healing several targets with the same roll shares the rounding for that pulse. Temporary HP grants and overhealing earn zero. |
| Manual entry | Choose the source, amount and affected enemies. Enter damage after reductions or total HP restored by one pulse. **Adjust threat** takes signed points and keeps the result at zero or higher. |

Use a fresh roll card for each separate healing pulse. Apply a single multi-target pulse from the same card to all its recipients. Use manual entry for direct sheet edits, external automation without a supported origin, or an effect adjudicated at the table. Use **Adjust threat** to correct an undo or an incorrectly credited effect. Different copies of the same creature stay separate through their combatant IDs. If a linked actor appears more than once and Foundry supplies only the actor identity, use manual entry for that application. A primary GM must be connected to save events. Scores persist across reloads and pausing encounter tracking. Ending and deleting the Combat discards its ledger.

## Check in a test world

Put a Warrior, Priest and two tokens of the same hostile creature in combat. Enable threat and tank mode for the Warrior. Apply 7 damage to the first creature from the Warrior's card. Its Warrior row should read **14**, while the second creature's row reads **0**. Apply a heal from the Priest's card to an ally missing only 5 HP. A heal that fills those 5 HP gives the Priest **2** with each witness. Disable witnessing on the second creature and apply a fresh 4-HP heal. The Priest should now have **4** with the first creature and **2** with the second. Reload the player view and check that the same standings appear.

Run the module's Node regression tests from this folder with `node --test`. The native apply workflow was checked against the D&D 5e 6.0.6 and 6.1.1 source. In an isolated Foundry v14.370 world using D&D 5e 6.0.6, GM and player clients displayed independent captions for one boss and two adds. Checks covered a GM override, a concealed target, a hidden add and disabling tracking. [Module manifest](module.json) · [D&D 5e 6.1.1 damage application](https://github.com/foundryvtt/dnd5e/blob/release-6.1.1/module/documents/actor/actor.mjs)
