import { Suspense } from "react"
import { Messenger } from "@/widgets/messenger/ui/Messenger"

export default function MessengerPage() {
  return (
    <Suspense fallback={<p role="status">Loading Messenger…</p>}>
      <Messenger />
    </Suspense>
  )
}
