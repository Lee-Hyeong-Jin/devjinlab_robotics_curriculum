import { describe, expect, it } from 'vitest'

import { tutorialTotals } from './tutorials'

describe('tutorialTotals', () => {
  it('counts the modules and lessons of every course', () => {
    const courses = [
      { modules: [{ lessons: [1, 2, 3] }, { lessons: [1] }] },
      { modules: [{ lessons: null }, { lessons: [1, 2] }, {}] },
    ]
    expect(tutorialTotals(courses)).toEqual({ modules: 5, lessons: 6 })
    expect(tutorialTotals([])).toEqual({ modules: 0, lessons: 0 })
  })
})
