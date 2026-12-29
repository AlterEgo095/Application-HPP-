'use client'

/** /portail/messages/new — nouvelle conversation (sujet + 1er message). */
import { useCallback, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { apiErrorMessage } from '@/components/hpp/commerce/api-messages'
import { api } from '@/lib/hpp-client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

export default function NewThreadPage() {
  const router = useRouter()
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = useCallback(async () => {
    setBusy(true)
    try {
      const d = await api<{ thread: { id: string } }>('/api/portail/messages', {
        method: 'POST',
        body: JSON.stringify({ subject: subject.trim(), body: body.trim() }),
      })
      toast.success('Conversation ouverte')
      router.push(`/portail/messages/${d.thread.id}`)
    } catch (e) {
      toast.error(apiErrorMessage((e as Error).message))
    } finally {
      setBusy(false)
    }
  }, [subject, body, router])

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-slate-900">Nouvelle conversation</h1>
      <div className="space-y-1.5">
        <Label htmlFor="thread-subject">Sujet</Label>
        <Input
          id="thread-subject"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="Ex : question sur ma facture"
          maxLength={120}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="thread-body">Message</Label>
        <textarea
          id="thread-body"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={5}
          maxLength={2000}
          placeholder="Votre message à l'équipe HPP…"
          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
        />
      </div>
      <Button
        type="button"
        onClick={submit}
        disabled={busy || subject.trim().length < 3 || body.trim().length < 1}
        className="w-full rounded-xl bg-[#0B5FFF] text-white hover:bg-[#0052E0]"
      >
        {busy ? 'Envoi…' : 'Envoyer'}
      </Button>
    </div>
  )
}
