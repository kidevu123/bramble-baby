import { useNavigate } from 'react-router-dom'
import { useChildren } from '../../hooks/useChildren'
import { describeDueDate, isExpecting } from '../../lib/child'
import { formatAge } from '../../lib/time'
import { ChevronDownIcon, GearIcon, LightbulbIcon, MailIcon } from '../icons'
import { Avatar } from '../ui/Avatar'
import { BackButton } from './BackButton'
import { ConnectionLine } from './ConnectionLine'
import './nav.css'

interface Props {
  title?: string
  /**
   * 'settings' ends the bar with the same two icons on every tab, lightbulb then gear, in the same place;
   * anything page-specific (rightSlot, then Home's inbox) sits to their left. 'custom' shows only rightSlot.
   */
  right?: 'settings' | 'none' | 'custom'
  rightSlot?: React.ReactNode
  onInbox?: () => void
  inboxCount?: number
  /** Pages reached from the top bar or a band (not a tab) show Back. */
  back?: boolean
  /** With more than one child: whether the name switches between them. Not on a page with Back, but on the child's own; not on the calendar, which is the household's. */
  switcher?: boolean
}

/** Where you are on the left (the page's name, large; on Home the child's name and age), the page's actions on the right. */
export function TopBar({ title, right = 'settings', rightSlot, onInbox, inboxCount = 0, back = false, switcher = !back }: Props) {
  const { child, children, select } = useChildren()
  const navigate = useNavigate()
  const several = switcher && children.length > 1
  // Home is named after the child. Elsewhere the child's name is worth its line only when there is more than one.
  const heading = title ?? child?.first_name ?? ''
  const sub = !child || !switcher ? null : title ? (several ? child.first_name : null) : isExpecting(child) ? describeDueDate(child) : `${formatAge(child.birth_date)} old`

  const text = (
    <span className="topbar-text">
      <span className="topbar-title truncate">{heading}</span>
      {sub ? <span className="topbar-sub truncate">{sub}</span> : null}
    </span>
  )

  return (
    <>
      <header className="topbar">
        <div className="topbar-left">
          {back ? <BackButton /> : null}
          {back && !several ? (
            text
          ) : child ? (
            several ? (
              <label className={title ? 'child-switch titled' : 'child-switch'}>
                {back ? null : <Avatar child={child} size={42} />}
                {text}
                <ChevronDownIcon className="child-switch-chev" />
                <select aria-label="Switch child" value={child.id} onChange={(e) => select(Number(e.target.value))}>
                  {children.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.first_name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              // One child: nothing to switch to, so this is a label, not a second way to the child's page.
              <span className="child-switch static">
                {title ? null : <Avatar child={child} size={42} />}
                {text}
              </span>
            )
          ) : (
            text
          )}
        </div>
        <div className="topbar-right">
          {right !== 'none' ? rightSlot : null}
          {right === 'settings' ? (
            <>
              {onInbox ? (
                <button type="button" className="topbar-icon" aria-label="Notifications" onClick={onInbox}>
                  <MailIcon />
                  {inboxCount ? <span className="topbar-badge">{inboxCount}</span> : null}
                </button>
              ) : null}
              <button type="button" className="topbar-icon" aria-label="Insights" onClick={() => navigate('/insights')}>
                <LightbulbIcon />
              </button>
              <button type="button" className="topbar-icon" aria-label="Settings" onClick={() => navigate('/settings')}>
                <GearIcon />
              </button>
            </>
          ) : null}
        </div>
      </header>
      <ConnectionLine />
    </>
  )
}
