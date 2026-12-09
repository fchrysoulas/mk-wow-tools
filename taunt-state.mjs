// A Warrior uses Taunt on their own turn. An enemy earlier in initiative
// can still spend it in the following round before the Warrior acts again.
export function activeTaunt(combat, enemyId, state) {
  const taunt = state?.pending?.[enemyId];
  if (!taunt || !combat.started || combat.round < taunt.round) return null;
  const age = combat.round - taunt.round;
  if (age === 0) return taunt;
  const sourceTurn = combat.turns.findIndex(c => c.id === taunt.sourceId);
  return age === 1 && sourceTurn >= 0 && combat.turn < sourceTurn ? taunt : null;
}

export function checkTauntUse(state, sourceId, requestId, round) {
  if (state?.seen?.[requestId]) throw new Error("This Taunt request was already resolved.");
  if (round < (state?.readyRound?.[sourceId] ?? 0)) throw new Error("Taunt is still on cooldown.");
}

export function recordTaunt(state, {sourceId, enemyId, requestId, round, failed}) {
  checkTauntUse(state, sourceId, requestId, round);
  const next = {...state,
    seen: {...state?.seen, [requestId]: true},
    readyRound: {...state?.readyRound, [sourceId]: round + 2}
  };
  if (failed) next.pending = {...state?.pending, [enemyId]: {id: requestId, sourceId, round}};
  return next;
}
