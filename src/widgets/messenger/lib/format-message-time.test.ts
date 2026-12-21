import { describe, expect, it } from "vitest"
import { formatConversationActivity, formatMessageTime } from "@/widgets/messenger/lib/format-message-time"
const local = (year: number, month: number, day: number, hour = 17, minute = 33) =>
  new Date(year, month - 1, day, hour, minute).toISOString()
describe("Messenger timestamps", () => {
  it("shows only the 24-hour time inside a bubble", () => expect(formatMessageTime(local(2026, 12, 21))).toBe("17:33"))
  it("shows a time for today's conversation, a weekday for recent days and a date for older ones", () => {
    const now = new Date(2026, 11, 21, 20)
    expect(formatConversationActivity(local(2026, 12, 21), now)).toBe("17:33")
    expect(formatConversationActivity(local(2026, 12, 20), now)).toBe("Sun")
    expect(formatConversationActivity(local(2026, 12, 15), now)).toBe("Tue")
    expect(formatConversationActivity(local(2026, 12, 14), now)).toBe("14 Dec")
    expect(formatConversationActivity(local(2025, 12, 21), now)).toBe("21 Dec 2025")
  })
  it("uses calendar days across midnight and daylight saving boundaries", () => {
    expect(formatConversationActivity(local(2026, 12, 20, 23, 59), new Date(2026, 11, 21, 0, 1))).toBe("Sun")
    expect(formatConversationActivity(local(2026, 3, 29, 0, 30), new Date(2026, 2, 30, 0, 1))).toBe("Sun")
  })
  it("does not render a broken date for missing or invalid timestamps", () => {
    expect(formatMessageTime("invalid")).toBe("")
    expect(formatConversationActivity("invalid")).toBe("")
  })
})
