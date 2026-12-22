# Initiative Tracker

A tool the DM uses at the table to keep a fight's turn order. Names are saved once. Initiative numbers are entered again for each fight.

## Language

**Combatant**:
A named creature in a fight, either a Character or an Enemy.
_Avoid_: unit, actor, token (those belong to Map Builder)

**Character**:
A Combatant controlled by a Player.
_Avoid_: PC, hero, player character

**Enemy**:
A Combatant controlled by the DM.
_Avoid_: monster, NPC, foe

**Preset**:
A saved list of Combatant names the DM can reuse. A Preset stores names and kinds, not Initiative numbers.
_Avoid_: roster, party, encounter template

**Combat**:
One fight that uses a Preset. The DM enters a new Initiative for each Combatant, then the tracker sorts the Turn Order.
_Avoid_: encounter, session, battle

**Initiative**:
The number a Combatant rolled or was given for this Combat. Higher numbers act first.
_Avoid_: roll, score, dex

**Turn Order**:
The Combatants of the current Combat, sorted by Initiative from highest to lowest.
_Avoid_: queue, list, ranking

**Turn**:
The Combatant whose action it is right now.
_Avoid_: active unit, current actor

**Round**:
One full pass through the Turn Order. The Round number goes up when the last Combatant finishes and the first Combatant acts again.
_Avoid_: cycle, loop
