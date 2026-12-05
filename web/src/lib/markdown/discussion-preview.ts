import 'server-only'

import type { Root, RootContent } from 'hast'
import rehypeSanitize from 'rehype-sanitize'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import remarkRehype from 'remark-rehype'
import { unified } from 'unified'

import { lessonSanitizeSchema } from './sanitize'

const previewParser = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkRehype)
  .use(rehypeSanitize, lessonSanitizeSchema)

const SUMMARY_LIMIT = 220

export function discussionSummary(body: string) {
  const tree = previewParser.runSync(previewParser.parse(body))

  function read(node: Root | RootContent): string {
    if (node.type === 'text') return node.value
    if (!('children' in node)) return ''
    const content = node.children.map(read).join('')
    return node.type === 'element' && ['td', 'th', 'br'].includes(node.tagName)
      ? content + ' '
      : content
  }

  const text = read(tree).replace(/\s+/g, ' ').trim()
  const characters = Array.from(text)
  return characters.length > SUMMARY_LIMIT
    ? characters.slice(0, SUMMARY_LIMIT).join('').trimEnd() + '…'
    : text
}
