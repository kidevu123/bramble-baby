import type { MouseEvent } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { CalendarIcon, ChartIcon, MilkBagIcon, PlayBlocksIcon, PlusCircleIcon } from '../icons'
import { sheetJustClosed } from '../ui/sheet-state'
import './nav.css'

const tabs = [
  { to: '/', label: 'Home', icon: PlusCircleIcon },
  { to: '/reports', label: 'History', icon: ChartIcon },
  { to: '/play', label: 'Play', icon: PlayBlocksIcon },
  { to: '/milk', label: 'Stash', icon: MilkBagIcon },
  { to: '/calendar', label: 'Calendar', icon: CalendarIcon },
]

/** Pages that belong to one tab: the doctor report is part of History. */
const OWNER: Record<string, string> = { '/report': '/reports' }

/** Which tab is lit: the page's own, or the one it is part of. Settings, Insights and what they lead to are no tab's page: none. */
function activeTab(pathname: string): string | null {
  return tabs.find((t) => t.to === pathname)?.to ?? OWNER[pathname] ?? null
}

export function TabBar() {
  const { pathname } = useLocation()
  const lit = activeTab(pathname)
  const guard = (e: MouseEvent) => {
    // The second half of a double tap on a sheet's Save must not switch tabs.
    if (sheetJustClosed()) e.preventDefault()
  }
  return (
    <nav className="tabbar" aria-label="Main navigation">
      {tabs.map(({ to, label, icon: Icon }) => (
        <NavLink key={to} to={to} end onClick={guard} className={to === lit ? 'tab active' : 'tab'}>
          <Icon className="tab-icon" />
          <span className="tab-label">{label}</span>
        </NavLink>
      ))}
    </nav>
  )
}
