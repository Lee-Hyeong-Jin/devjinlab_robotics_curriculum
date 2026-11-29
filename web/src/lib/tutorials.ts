/** Counts shown on the tutorials index and in its description. */
export function tutorialTotals(
  courses: ReadonlyArray<{ modules: ReadonlyArray<{ lessons?: ReadonlyArray<unknown> | null }> }>,
): { lessons: number; modules: number } {
  const modules = courses.flatMap((course) => course.modules)
  return {
    modules: modules.length,
    lessons: modules.reduce((sum, mod) => sum + (mod.lessons?.length ?? 0), 0),
  }
}
