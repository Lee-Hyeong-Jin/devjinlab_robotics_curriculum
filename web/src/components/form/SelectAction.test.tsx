import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

import type { ActionState } from '@/lib/actions/result'

import { SelectAction } from './SelectAction'

it('submits only changed fields and keeps the edit when saving fails', async () => {
  const action = vi.fn(async (_previous: ActionState, _form: FormData) => ({
    error: 'Save failed',
  }))
  render(
    <SelectAction
      action={action}
      hidden={{ userId: '5' }}
      label="Save"
      pendingLabel="Saving"
      selects={[
        {
          name: 'role',
          label: 'Role',
          value: 'learner',
          options: [
            { value: 'learner', label: 'Learner' },
            { value: 'author', label: 'Author' },
          ],
        },
        {
          name: 'status',
          label: 'Status',
          value: '',
          options: [
            { value: '', label: 'Pending deletion' },
            { value: 'active', label: 'Active' },
          ],
        },
      ]}
    />,
  )

  const role = screen.getByRole('combobox', { name: 'Role' })
  fireEvent.change(role, { target: { value: 'author' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))

  expect(await screen.findByRole('alert')).toHaveTextContent('Save failed')
  expect(role).toHaveValue('author')
  expect(action.mock.calls[0]?.[1].get('role')).toBe('author')
  expect(action.mock.calls[0]?.[1].has('status')).toBe(false)
})
