import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { TabBar } from './TabBar'

const lit = (path: string) => {
  const { container, unmount } = render(<MemoryRouter initialEntries={[path]}><TabBar /></MemoryRouter>)
  const names = [...container.querySelectorAll('.tab.active')].map((t) => t.textContent)
  unmount()
  return names
}

describe('the lit tab', () => {
  it('is the page you are on, and none in Settings and what it leads to, wherever they were opened from', () => {
    expect(lit('/reports')).toEqual(['History'])
    expect(lit('/report')).toEqual(['History'])
    for (const page of ['/settings', '/child', '/guide', '/nap', '/plans', '/insights']) expect(lit(page), page).toEqual([])
    expect(lit('/')).toEqual(['Home'])
  })
})
