import { describe, expect, it } from "vitest"
import { isCommentValid, mergeComments } from "./comment"
import type { SchemaPostCommentDto } from "@/shared/api/schema"

const commentFixture = (id: string, userId = "viewer", createdAt = "2026-12-15T10:00:00Z"): SchemaPostCommentDto => ({
  id,
  postId: "post",
  parentCommentId: null,
  text: id,
  createdAt,
  author: { userId, username: "Server username", avatarUrl: null },
  likesCount: 0,
  isLiked: false,
})

describe("comment text and ordering", () => {
  it.each(["", " ", "\n\t", "x".repeat(301), "x" + " ".repeat(300)])("rejects invalid text %#", (text) => {
    expect(isCommentValid(text)).toBe(false)
  })
  it.each(["x", "x".repeat(300), "  hello\n "])("accepts valid text %#", (text) => {
    expect(isCommentValid(text)).toBe(true)
  })
  it("deduplicates confirmed responses while preserving viewer-first and newest-first order", () => {
    const own = commentFixture("own", "viewer", "2026-12-14T00:00:00Z")
    const newest = commentFixture("new", "viewer")
    const other = commentFixture("other", "other", "2026-12-16T00:00:00Z")
    expect(mergeComments("viewer", [newest], [other, own, newest]).map((c) => c.id)).toEqual(["new", "own", "other"])
  })
})
