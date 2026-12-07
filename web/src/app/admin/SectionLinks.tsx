export function SectionLinks({
  label,
  sections,
}: {
  label: string
  sections: ReadonlyArray<readonly [string, string]>
}) {
  return (
    <nav aria-label={label} className="border-ui-border mb-5 border-b">
      <ul className="flex flex-wrap gap-x-5 text-sm">
        {sections.map(([id, title]) => (
          <li key={id}>
            <a
              href={`#${id}`}
              className="text-ui-muted-foreground hover:text-ui-accent-foreground inline-flex min-h-11 items-center font-medium hover:underline hover:underline-offset-4"
            >
              {title}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}
