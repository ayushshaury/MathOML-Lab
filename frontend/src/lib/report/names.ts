/** A heading and an axis have room for about this much */
const LONGEST = 40;

/** Survey tables have whole questions as column names. This gives each of those a short name that no other column has. */
export function shortNames(names: string[]): Map<string, string> {
  const long = names.filter((n) => n.length > LONGEST);
  const taken = new Set(names);
  const start = (n: string) => n.slice(0, LONGEST - 1).replace(/[\s_]+[^\s_]*$/, "").replace(/[\s,;:.(_-]+$/, "");
  const alike = (n: string) => long.some((m) => m !== n && start(m) === start(n));
  return new Map(long.map((n) => {
    // A form with a grid of questions puts the row of the grid last: “How satisfied were you with each of these? [Food]”
    const row = n.match(/\[([^\]]{2,36})\]\s*$/)?.[1].trim();
    const base = row && !taken.has(row) ? row : alike(n) ? `${n.slice(0, 18).trimEnd()}…${n.slice(-20).trimStart()}` : `${start(n)}…`;
    let name = base;
    for (let i = 2; taken.has(name); i++) name = `${base} (${i})`;
    taken.add(name);
    return [n, name];
  }));
}
