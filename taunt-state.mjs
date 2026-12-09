// Records from previous module versions may have an explicit expiry round.
export function activeTaunt(combat, enemyId, state) {
  const taunt = state?.pending?.[enemyId];
  if (!taunt || !combat.started || combat.round < taunt.round) return null;
  const expiry = taunt.expiresRound ?? taunt.round + 1;
  if (combat.round < expiry) return taunt;
  const sourceTurn = combat.turns.findIndex(c => c.id === taunt.sourceId);
  return combat.round === expiry && sourceTurn >= 0 && combat.turn < sourceTurn ? taunt : null;
}

export function checkTauntUse(state, requestId) {
  if (state?.seen?.[requestId]) throw new Error("This Taunt request was already resolved.");
}

export function recordTaunt(state, {sourceId, enemyId, requestId, round}) {
  checkTauntUse(state, requestId);
  return {
    seen: {...state?.seen, [requestId]: true},
    pending: {...state?.pending, [enemyId]: {id: requestId, sourceId, round}}
  };
}
