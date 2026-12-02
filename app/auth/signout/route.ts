import { createClient } from '@/utils/supabase/server'
import { revalidatePath } from 'next/cache'

export async function POST() {
  const supabase = await createClient()

  await supabase.auth.signOut()
  revalidatePath('/', 'layout')
  return new Response(null, { status: 303, headers: { Location: '/login' } })
}
