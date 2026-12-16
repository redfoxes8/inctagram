import type { SchemaPostCommentDto } from "@/shared/api/schema"

export const COMMENT_MAX_LENGTH = 300

export function isCommentValid(text: string) {
  return text.trim().length > 0 && text.length <= COMMENT_MAX_LENGTH
}

// The API orders the viewer's comments first, newest first within each group.
export function mergeComments(viewerId: string, ...groups: SchemaPostCommentDto[][]) {
  const unique = new Map<string, SchemaPostCommentDto>()
  groups.flat().forEach((comment) => unique.set(comment.id, comment))
  return [...unique.values()].sort(
    (a, b) =>
      Number(b.author.userId === viewerId) - Number(a.author.userId === viewerId) ||
      Date.parse(b.createdAt) - Date.parse(a.createdAt),
  )
}
