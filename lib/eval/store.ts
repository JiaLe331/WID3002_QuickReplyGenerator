import { supabase } from '@/lib/supabase'

export interface EvalEntry {
  id: string
  created_at: string
  model: string
  reply_as: string
  suggestions: string[]
  selected_index: number | null
  regenerated: boolean
}

export async function recordShown(
  model: string,
  replyAs: string,
  suggestions: string[],
): Promise<string> {
  const { data, error } = await supabase
    .from('eval_entries')
    .insert({ model, reply_as: replyAs, suggestions })
    .select('id')
    .single()
  if (error) throw error
  return data.id
}

export async function recordSelection(id: string, index: number): Promise<void> {
  const { error } = await supabase
    .from('eval_entries')
    .update({ selected_index: index })
    .eq('id', id)
  if (error) throw error
}

export async function recordRegenerated(id: string): Promise<void> {
  const { error } = await supabase
    .from('eval_entries')
    .update({ regenerated: true })
    .eq('id', id)
  if (error) throw error
}

export async function getEntries(): Promise<EvalEntry[]> {
  const { data, error } = await supabase
    .from('eval_entries')
    .select('*')
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data ?? []).map((row) => ({
    ...row,
    suggestions: Array.isArray(row.suggestions) ? row.suggestions : [],
  }))
}

export async function clearEntries(): Promise<void> {
  const { error } = await supabase
    .from('eval_entries')
    .delete()
    .not('id', 'is', null)
  if (error) throw error
}
