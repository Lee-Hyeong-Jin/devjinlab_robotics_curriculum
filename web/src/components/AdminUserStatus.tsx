import { Chip, type ChipTone } from '@/components/Chip'
import type { UserStatus } from '@/lib/api/types'

const statusTone: Record<UserStatus, ChipTone> = {
  active: 'success',
  disabled: 'neutral',
  pending_deletion: 'warning',
  deleted: 'locked',
}

export function AdminUserStatus({ status, label }: { status: UserStatus; label: string }) {
  return <Chip tone={statusTone[status]}>{label}</Chip>
}
