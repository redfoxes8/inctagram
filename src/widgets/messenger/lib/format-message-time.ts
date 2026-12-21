export function formatMessageTime(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ""
  return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" }).format(date)
}

export function formatConversationActivity(value: string, now = new Date()): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ""
  // Compare local calendar days without treating a daylight-saving transition as a 24-hour day.
  const calendarDay = (day: Date) => Date.UTC(day.getFullYear(), day.getMonth(), day.getDate()) / 86400000
  const days = calendarDay(now) - calendarDay(date)
  if (days === 0) return formatMessageTime(value)
  if (days > 0 && days < 7) return new Intl.DateTimeFormat("en-GB", { weekday: "short" }).format(date)
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  }).format(date)
}
