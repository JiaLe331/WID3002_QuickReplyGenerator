'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

const NAV = [
  { href: '/settings/models', label: 'Models' },
  { href: '/settings/calendar', label: 'Calendar' },
  { href: '/settings/eval', label: 'Eval' },
]

export default function SettingsLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const pathname = usePathname()
  return (
    <div className="flex h-full flex-col md:flex-row">
      <aside className="flex-shrink-0 border-b border-gray-100 bg-white md:w-56 md:border-b-0 md:border-r md:p-4">
        <div className="flex items-center gap-2 px-3 py-2.5 md:flex-col md:items-stretch md:gap-0 md:p-0">
          <Link
            href="/chat"
            className="flex items-center gap-1 whitespace-nowrap text-sm text-gray-500 hover:text-gray-800 md:mb-4"
          >
            <span aria-hidden>←</span>
            <span className="hidden sm:inline">Back to chat</span>
          </Link>
          <h2 className="hidden font-semibold md:mb-2 md:block">Settings</h2>
          <nav className="flex flex-1 gap-1 overflow-x-auto md:flex-col md:overflow-visible">
            {NAV.map((n) => {
              const active = pathname.startsWith(n.href)
              return (
                <Link
                  key={n.href}
                  href={n.href}
                  className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition-colors md:px-2 ${
                    active
                      ? 'bg-blue-50 text-primary'
                      : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
                  }`}
                >
                  {n.label}
                </Link>
              )
            })}
          </nav>
        </div>
      </aside>
      <main className="flex-1 overflow-auto p-4 md:p-6">{children}</main>
    </div>
  )
}
