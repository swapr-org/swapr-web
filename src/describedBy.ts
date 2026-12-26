export function describedBy(...ids: (string | false)[]): string | undefined {
  const present = ids.filter((id) => id !== false);
  return present.length > 0 ? present.join(' ') : undefined;
}
