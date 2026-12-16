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
      Date.parse(b.createdAt) - Date.parse(a.createdAt) ||
      b.id.localeCompare(a.id),
  )
}

export type CommentThread = {
  comment: SchemaPostCommentDto
  replies: CommentThread[]
}

// Build threads only after merging all loaded pages: a reply can arrive before
// its parent because the server puts the viewer's entries first.
export function buildCommentThreads(viewerId: string, comments: SchemaPostCommentDto[]) {
  const sorted = mergeComments(viewerId, comments)
  const nodes = new Map<string, CommentThread>(sorted.map((comment) => [comment.id, { comment, replies: [] }]))
  const roots: CommentThread[] = []
  const unresolved: CommentThread[] = []
  for (const comment of sorted) {
    const node = nodes.get(comment.id)!
    if (!comment.parentCommentId) roots.push(node)
    else {
      const parent = nodes.get(comment.parentCommentId)
      if (parent) parent.replies.push(node)
      else unresolved.push(node)
    }
  }
  return { roots, unresolved }
}
