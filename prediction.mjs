// Threat scores belong to a single enemy. Keep the incumbent on a positive
// tie. A tie without an incumbent is the GM's call.
export function predictTarget(scores, eligibleIds, incumbentId = null) {
  let high = 0;
  const leaders = [];
  for (const id of eligibleIds) {
    const points = scores?.[id] ?? 0;
    if (points <= 0 || points < high) continue;
    if (points > high) {
      leaders.length = 0;
      high = points;
    }
    leaders.push(id);
  }
  const tied = leaders.length > 1;
  const id = tied ? (leaders.includes(incumbentId) ? incumbentId : null) : (leaders[0] ?? null);
  return {id, tied};
}
