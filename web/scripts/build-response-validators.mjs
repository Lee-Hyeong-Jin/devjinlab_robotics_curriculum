// Compile validators ahead of time because the Next.js Edge runtime forbids eval.
import { readFile, writeFile } from 'node:fs/promises'

import Ajv2020 from 'ajv/dist/2020.js'
import standaloneCode from 'ajv/dist/standalone/index.js'
import addFormats from 'ajv-formats'

const source = new URL('../src/lib/api/responses.generated.json', import.meta.url)
const output = new URL('../src/lib/api/response-validators.generated.cjs', import.meta.url)
const contract = JSON.parse(await readFile(source, 'utf8'))
const id = 'urn:robotics:api-responses'
const ajv = new Ajv2020({ code: { source: true } })
addFormats(ajv)

const compiled = {}
const mapping = []
const definitions = { ...contract.components.schemas }
for (const [key, schema] of Object.entries(contract.responses)) {
  const empty = schema === null || (key.endsWith(' 202') && !Object.keys(schema).length)
  if (schema === null) {
    mapping.push(`${JSON.stringify(key)}: { empty: true, validate: null }`)
    continue
  }
  const name = `response${mapping.length}`
  const pointer = key.replaceAll('~', '~0').replaceAll('/', '~1')
  definitions[key] = schema
  compiled[name] = `${id}#/$defs/${encodeURIComponent(pointer)}`
  mapping.push(`${JSON.stringify(key)}: { empty: ${empty}, validate: exports.${name} }`)
}
ajv.addSchema({ $defs: definitions }, id)
await writeFile(
  output,
  `${standaloneCode(ajv, compiled)}\nmodule.exports = {\n${mapping.join(',\n')}\n};\n`,
)
