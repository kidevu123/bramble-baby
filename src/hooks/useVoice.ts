import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { companion, type VoiceStatus } from '../lib/api/companion'

const VOICE_KEY = ['voice'] as const

/** Logging by voice as the companion has it. `watch` while its sheet is open, so a first sentence shows as it lands. */
export function useVoice(watch: boolean) {
  const qc = useQueryClient()
  const query = useQuery<VoiceStatus>({ queryKey: VOICE_KEY, queryFn: companion.voice.status, staleTime: 30_000, retry: false, refetchInterval: watch ? 5_000 : false })
  const put = (status: VoiceStatus) => qc.setQueryData(VOICE_KEY, status)
  const on = useMutation({ mutationFn: companion.voice.on, onSuccess: put })
  const off = useMutation({ mutationFn: companion.voice.off, onSuccess: put })
  return { status: query.data, error: query.error, on, off }
}
