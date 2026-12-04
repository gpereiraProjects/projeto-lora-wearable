// A square assignment allows unmatched works to use a dummy or unavailable edge.
// The penalty makes matching another work cheaper than any change in total distance.
export function closestAssignments(candidatesByWork) {
  const works = [...candidatesByWork.keys()];
  const devices = [...new Set(works.flatMap((work) => candidatesByWork.get(work).map(({ device }) => device.id)))];
  const size = Math.max(works.length, devices.length);
  const candidates = works.map((work) => new Map(candidatesByWork.get(work).map((edge) => [edge.device.id, edge])));
  const largestDistance = Math.max(0, ...candidates.map((row) =>
    [...row.values()].reduce((maximum, edge) => Math.max(maximum, edge.distanceMetres), 0)));
  const unmatchedCost = works.length * largestDistance + 1;
  const cost = (row, column) => row > works.length ? 0
    : candidates[row - 1].get(devices[column - 1])?.distanceMetres ?? unmatchedCost;

  // Hungarian algorithm. Column zero starts each search for an augmenting path.
  const rowPotential = Array(size + 1).fill(0);
  const columnPotential = Array(size + 1).fill(0);
  const owner = Array(size + 1).fill(0);
  const predecessor = Array(size + 1).fill(0);
  const reducedCost = (row, column) => cost(row, column) - rowPotential[row] - columnPotential[column];
  for (let row = 1; row <= size; row++) {
    owner[0] = row;
    const minimum = Array(size + 1).fill(Infinity);
    const used = Array(size + 1).fill(false);
    let column = 0;
    do {
      used[column] = true;
      let step = Infinity;
      let next = 0;
      for (let candidate = 1; candidate <= size; candidate++) {
        if (used[candidate]) continue;
        const distance = reducedCost(owner[column], candidate);
        if (distance < minimum[candidate]) {
          minimum[candidate] = distance;
          predecessor[candidate] = column;
        }
        if (minimum[candidate] < step) {
          step = minimum[candidate];
          next = candidate;
        }
      }
      for (let candidate = 0; candidate <= size; candidate++) {
        if (used[candidate]) {
          rowPotential[owner[candidate]] += step;
          columnPotential[candidate] -= step;
        } else {
          minimum[candidate] -= step;
        }
      }
      column = next;
    } while (owner[column]);
    while (column) {
      const previous = predecessor[column];
      owner[column] = owner[previous];
      column = previous;
    }
  }

  // An edge can appear in another optimum if it belongs to a cycle of
  // zero reduced cost edges relative to the assignment just found.
  const reverse = Array.from({ length: size + 1 }, () => []);
  for (let row = 1; row <= size; row++)
    for (let column = 1; column <= size; column++)
      if (reducedCost(row, column) === 0) reverse[owner[column]].push(row);

  return works.map((work, index) => {
    const row = index + 1;
    const reachable = new Set([row]);
    for (const next of reachable)
      for (const predecessor of reverse[next]) reachable.add(predecessor);

    const options = [];
    let canStayUnmatched = false;
    for (let column = 1; column <= size; column++) {
      if (reducedCost(row, column) !== 0 || !reachable.has(owner[column])) continue;
      const edge = candidates[index].get(devices[column - 1]);
      if (edge) options.push(edge);
      else canStayUnmatched = true;
    }
    return { work, options, ambiguous: options.length > 1 || (options.length === 1 && canStayUnmatched) };
  });
}
