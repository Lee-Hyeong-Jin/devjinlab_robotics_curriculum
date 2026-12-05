import { redirect } from 'next/navigation'

export default async function CommunityMembersPage({
  searchParams,
}: {
  searchParams: Promise<{ scope?: string }>
}) {
  const { scope } = await searchParams
  redirect(scope === 'followers' || scope === 'following' ? `/profile?tab=${scope}` : '/community')
}
