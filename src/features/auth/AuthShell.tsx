import type { FormEvent, ReactNode } from 'react'
import { Logo } from '../../components/icons'
import './auth.css'

/** The two screens before Home (signing in, adding the child): the app icon's berry over a panel with the form. */
export function AuthShell({ title, sub, onSubmit, children }: { title: string; sub: string; onSubmit: (e: FormEvent) => void; children: ReactNode }) {
  return (
    <main className="auth-page">
      <div className="auth-hero" aria-hidden>
        <Logo className="auth-logo" />
      </div>
      <form className="auth-panel" onSubmit={onSubmit}>
        <div className="auth-head">
          <h1>{title}</h1>
          <p className="muted">{sub}</p>
        </div>
        {children}
      </form>
    </main>
  )
}
