import validators from './response-validators.generated.cjs'

const templates = Object.keys(validators)
  .filter((key) => key.includes('{'))
  .map((key) => {
    const [method, path = '', status] = key.split(' ')
    return { key, method, status, segments: path.split('/') }
  })

function responseKey(method: string, path: string, status: number): string | undefined {
  const key = `${method} ${path} ${status}`
  if (Object.hasOwn(validators, key)) return key
  const segments = path.split('/')
  return templates.find(
    (template) =>
      template.method === method &&
      template.status === String(status) &&
      template.segments.length === segments.length &&
      template.segments.every((expected, i) =>
        expected.startsWith('{') ? Boolean(segments[i]) : expected === segments[i],
      ),
  )?.key
}

/** Validate the successful JSON response for the actual operation and status. */
export function matchesResponse(
  method: string,
  path: string,
  status: number,
  data: unknown,
): boolean {
  const key = responseKey(method, path, status)
  if (!key) return false
  const response = validators[key]
  if (!response) return false
  return data === undefined ? response.empty : (response.validate?.(data) ?? false)
}
