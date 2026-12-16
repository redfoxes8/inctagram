import { describe, expect, it } from "vitest"
import { buildCommentThreads, isCommentValid, mergeComments } from "./comment"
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

  it("sorts the union of pages, not each page independently, and uses an id tie-breaker", () => {
    const pages = [
      [commentFixture("other-new", "other", "2026-12-16T00:00:00Z"), commentFixture("a", "viewer")],
      [commentFixture("b", "viewer"), commentFixture("other-old", "other", "2026-12-14T00:00:00Z")],
    ]
    expect(mergeComments("viewer", ...pages).map((c) => c.id)).toEqual(["b", "a", "other-new", "other-old"])
  })

  it("attaches replies from earlier pages to their real parents and sorts every sibling group globally", () => {
    const parent = commentFixture("parent", "other", "2026-12-14T00:00:00Z")
    const ownParent = commentFixture("own-parent", "viewer", "2026-12-13T00:00:00Z")
    const ownReply = { ...commentFixture("own-reply", "viewer"), parentCommentId: "parent" }
    const otherReply = { ...commentFixture("other-reply", "other", "2026-12-16T00:00:00Z"), parentCommentId: "parent" }
    const nested = { ...commentFixture("nested"), parentCommentId: "own-reply" }
    const threads = buildCommentThreads(
      "viewer",
      mergeComments("viewer", [ownReply, otherReply], [parent, nested, ownParent, ownReply]),
    )
    expect(threads.roots.map((n) => n.comment.id)).toEqual(["own-parent", "parent"])
    expect(threads.roots[1]?.replies.map((n) => n.comment.id)).toEqual(["own-reply", "other-reply"])
    expect(threads.roots[1]?.replies[0]?.replies[0]?.comment.id).toBe("nested")
    expect(threads.unresolved).toEqual([])
  })

  it("does not silently turn an unloaded parent's reply into a root comment", () => {
    const reply = { ...commentFixture("reply"), parentCommentId: "not-loaded" }
    const pending = buildCommentThreads("viewer", [reply])
    expect(pending.roots).toEqual([])
    expect(pending.unresolved[0]?.comment).toEqual(reply)
    const loaded = buildCommentThreads("viewer", [reply, commentFixture("not-loaded", "other")])
    expect(loaded.unresolved).toEqual([])
    expect(loaded.roots[0]?.replies[0]?.comment).toEqual(reply)
  })
})
