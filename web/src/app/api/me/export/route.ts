import { exportDownload } from '@/lib/api/export-download'

export function GET(): Promise<Response> {
  return exportDownload('profile')
}
