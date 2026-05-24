import Link from 'next/link'

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-full">
      <aside className="w-56 bg-white border-r border-gray-100 p-4 text-sm flex-shrink-0">
        <Link href="/chat" className="block mb-4 text-gray-500 hover:text-gray-800">
          ← Back to chat
        </Link>
        <h2 className="font-semibold mb-2">Settings</h2>
        <nav className="flex flex-col gap-1">
          <Link href="/settings/models" className="px-2 py-1 rounded hover:bg-gray-50">
            Models
          </Link>
          <Link href="/settings/calendar" className="px-2 py-1 rounded hover:bg-gray-50">
            Calendar
          </Link>
          <Link href="/settings/eval" className="px-2 py-1 rounded hover:bg-gray-50">
            Eval
          </Link>
        </nav>
      </aside>
      <main className="flex-1 p-6 overflow-auto">{children}</main>
    </div>
  )
}
