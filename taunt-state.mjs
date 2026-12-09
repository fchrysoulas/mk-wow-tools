// Older records came from the Warrior's own turn and expire next round.
export function activeTaunt(combat, enemyId, state) {
  const taunt = state?.pending?.[enemyId];
  if (!taunt || !combat.started || combat.round < taunt.round) return null;
  const expiry = taunt.expiresRound ?? taunt.round + 1;
  if (combat.round < expiry) return taunt;
  const sourceTurn = combat.turns.findIndex(c => c.id === taunt.sourceId);
  return combat.round === expiry && sourceTurn >= 0 && combat.turn < sourceTurn ? taunt : null;
}

export function checkTauntUse(state, sourceId, requestId, round, mode = "warrior") {
  if (state?.seen?.[requestId]) throw new Error("This Taunt request was already resolved.");
  if (mode === "warrior" && round < (state?.readyRound?.[sourceId] ?? 0)) throw new Error("Warrior Taunt is still on cooldown.");
}

export function recordTaunt(state, {sourceId, enemyId, requestId, round, expiresRound = round + 1, failed, mode = "warrior"}) {
  checkTauntUse(state, sourceId, requestId, round, mode);
  const next = {...state, seen: {...state?.seen, [requestId]: true}};
  if (mode === "warrior") next.readyRound = {...state?.readyRound, [sourceId]: round + 2};
  if (failed) next.pending = {...state?.pending, [enemyId]: {id: requestId, sourceId, round, expiresRound}};
  return next;
}
