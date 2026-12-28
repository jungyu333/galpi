// @vitest-environment jsdom

import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import { App } from './App'

afterEach(cleanup)

test('renders the Galpi wordmark with a Korean accessible name', () => {
  render(<App />)

  const main = screen.getByRole('main')
  const heading = within(main).getByRole('heading', { level: 1, name: '갈피' })

  expect(heading.textContent).toBe('Galpi')
})

test('renders a static window', () => {
  render(<App />)

  expect(screen.queryByRole('button')).toBeNull()
  expect(screen.queryByRole('link')).toBeNull()
})
