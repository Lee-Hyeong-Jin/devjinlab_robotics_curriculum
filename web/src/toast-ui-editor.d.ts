// The upstream package ships declarations but omits them from its exports map.
declare module '@toast-ui/editor' {
  export default class Editor {
    constructor(options: {
      el: HTMLElement
      height?: string
      initialEditType?: 'markdown' | 'wysiwyg'
      previewStyle?: 'tab' | 'vertical'
      language?: string
      usageStatistics?: boolean
      theme?: string
      autofocus?: boolean
      toolbarItems?: string[][]
      customHTMLSanitizer?: (html: string) => string
      hooks?: {
        addImageBlobHook?: (image: Blob, insert: (url: string, alt?: string) => void) => void
      }
    })
    getMarkdown(): string
    replaceSelection(text: string): void
    exec(command: string, params: Record<string, unknown>): void
    destroy(): void
  }
}

declare module '@toast-ui/editor/dist/i18n/ko-kr'
