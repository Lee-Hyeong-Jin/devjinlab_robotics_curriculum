// @vitest-environment node
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import { apiPost } from '@/lib/api/client'
import { renderMarkdown } from '@/lib/markdown/render'

import { publishDiscussion } from './discussion'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }))
vi.mock('@/lib/auth', () => ({ requireUser: vi.fn() }))
vi.mock('@/lib/api/client', () => ({ apiPost: vi.fn() }))

async function publishPost(draft: string, filenames: string[]) {
  const post = vi.mocked(apiPost)
  post.mockReset()
  post.mockResolvedValue({ id: 1 })
  const form = new FormData()
  form.set('title', 'New post')
  form.set('body', draft)
  for (const filename of filenames) {
    form.append('images', new File(['image'], filename, { type: 'image/png' }))
  }

  await publishDiscussion({ kind: 'community' }, '/community', {}, form)
  const [request] = post.mock.calls
  if (!request) throw new Error('Expected the draft to be sent to the API')
  return request[1] as { body: string; images: { id: string }[] }
}

describe('publishing community attachments', () => {
  it('keeps a full draft and three long filenames within the API body limit', async () => {
    const draft = 'a'.repeat(4000)
    const { body, images } = await publishPost(
      draft,
      ['a', 'b', 'c'].map((letter) => letter.repeat(100) + '.png'),
    )

    expect(body.endsWith(draft)).toBe(true)
    expect(body.length).toBeLessThanOrEqual(4400)
    expect(images).toHaveLength(3)
    for (const { id } of images) {
      expect(body).toContain(`(/discussion-media/${id})`)
    }
  })

  it('renders an attachment as an image when the draft ends in an open code fence', async () => {
    const { body, images } = await publishPost('~~~python\nprint(1)', ['robot.png'])
    const html = renderToStaticMarkup(renderMarkdown(body, { discussion: true }).content)

    expect(html).toContain(`<img src="/discussion-media/${images[0]?.id}" alt="robot.png"`)
    expect(html).toContain('<pre')
  })
})
