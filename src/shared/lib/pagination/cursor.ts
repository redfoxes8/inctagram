// Stop even if a service accidentally returns an already consumed cursor.
export function nextCursor(cursor: string | null | undefined, used: readonly (string | undefined)[]) {
  return cursor && !used.includes(cursor) ? cursor : undefined
}

export function uniqueBy<T>(items: readonly T[], key: (item: T) => string): T[] {
  return [...new Map(items.map((item) => [key(item), item])).values()]
}
