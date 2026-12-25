/** Builds "Copy of Name", adding a number when that name is already used. */
export function copyName(name: string, existingNames: Iterable<string>): string {
  const taken = new Set([...existingNames].map((value) => value.trim().toLowerCase()));
  const base = `Copy of ${name.trim()}`;
  if (!taken.has(base.toLowerCase())) return base;
  let index = 2;
  while (taken.has(`${base} (${index})`.toLowerCase())) index += 1;
  return `${base} (${index})`;
}
