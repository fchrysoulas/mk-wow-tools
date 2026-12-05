// State belongs to one Combat. Keys in the ledger are Combatant IDs, so two
// unlinked tokens for the same creature have independent totals.
export function applyEvent(state, { id, kind, sourceId, enemyIds, amount, tank, pulseId }) {
  if (!id || !sourceId || !Array.isArray(enemyIds) || !enemyIds.length) return state;
  if (!Number.isSafeInteger(amount) || !amount || (amount < 0 && kind !== "adjust")) return state;
  if (!["damage", "healing", "adjust"].includes(kind) || state.seen?.[id]) return state;

  const scores = { ...state.scores };
  const pulses = { ...state.pulses };
  const sourcePulse = pulseId && kind === "healing"
    ? { ...pulses[pulseId]?.[sourceId] } : null;
  for (const enemyId of new Set(enemyIds)) {
    const row = { ...scores[enemyId] };
    let points = amount;
    if (kind === "healing") {
      const prior = sourcePulse?.[enemyId] ?? 0;
      points = Math.floor((prior + amount) / 2) - Math.floor(prior / 2);
      if (sourcePulse) sourcePulse[enemyId] = prior + amount;
    } else if (kind === "damage" && tank) {
      points *= 2;
    }
    if (points) row[sourceId] = Math.max(0, (row[sourceId] ?? 0) + points);
    scores[enemyId] = row;
  }
  if (sourcePulse) pulses[pulseId] = { ...pulses[pulseId], [sourceId]: sourcePulse };
  return { ...state, scores, pulses, seen: { ...state.seen, [id]: true } };
}
