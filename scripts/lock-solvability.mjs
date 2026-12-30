import { deriveLockSolution } from '../supabase/functions/_shared/lock-solutions.ts';

const targets = {
  pattern: [8, 18],
  safedial: [12, 22],
  colorcode: [15, 28],
  keypad: [10, 30],
};

for (const [type, range] of Object.entries(targets)) {
  const solution = deriveLockSolution(type, 'solvability-seed', 0.18);
  if (!solution || (Array.isArray(solution) && solution.length === 0)) {
    throw new Error(`${type} produced no solution`);
  }
  console.log(`${type} solvable, target ${range[0]}-${range[1]}s, solution length ${Array.isArray(solution) ? solution.length : String(solution).length}`);
}
