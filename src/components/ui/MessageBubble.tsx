'use client'

/**
 * MessageBubble (Phase 6.5, Gap 3) — bulle de chat avec pièces jointes :
 * image → mini-card + preview inline (thumbnail via route download authentifiée),
 * PDF → icône + nom + bouton "Ouvrir". pending=true → badge ⏳ (mutation offline).
 */
import { FileText } from 'lucide-react'
import { fmtDateTime } from '@/lib/hpp-client'
import { formatBytes } from '@/components/ui/MessageComposer'

export interface MessageAttachmentView {
  id: string
  title: string | null
  mimeType: string
  sizeBytes: number
}

interface Props {
  body: string
  senderRole: string
  createdAt: string
  attachments?: MessageAttachmentView[]
  pending?: boolean // message local en attente de sync (offline)
  own?: boolean // bulle à droite (défaut : senderRole CLIENT)
  label?: string // libellé auteur (défaut : Vous / HPP)
  downloadBase?: string // base des routes download (portail par défaut, gestion côté staff)
}

function downloadUrl(id: string, base?: string): string {
  return `${base ?? '/api/portail/messages/attachments'}/${id}/download`
}

export function MessageBubble({ body, senderRole, createdAt, attachments, pending, own, label, downloadBase }: Props) {
  const isClient = own ?? senderRole === 'CLIENT'
  const authorLabel = label ?? (senderRole === 'CLIENT' ? 'Vous' : 'HPP')
  return (
    <div className={`flex ${isClient ? 'justify-end' : 'justify-start'}`}>
      <div
        className={`max-w-[80%] rounded-2xl px-3 py-2 ${
          isClient ? 'bg-[#0B5FFF] text-white' : 'bg-white border border-slate-200 text-slate-800'
        }`}
        data-hpp-msg-role={senderRole}
      >
        <p className="text-sm whitespace-pre-wrap">{body}</p>

        {attachments && attachments.length > 0 && (
          <ul className="mt-2 space-y-1.5">
            {attachments.map((a) => {
              const isImage = a.mimeType.startsWith('image/')
              return (
                <li key={a.id} className="rounded-xl overflow-hidden border border-black/10 bg-black/5">
                  {isImage ? (
                    <a href={downloadUrl(a.id, downloadBase)} target="_blank" rel="noreferrer" aria-label={`Ouvrir l'image ${a.title ?? ''}`}>
                      <img src={downloadUrl(a.id, downloadBase)} alt={a.title ?? 'Pièce jointe'} className="max-h-44 w-full object-cover" loading="lazy" />
                    </a>
                  ) : null}
                  <div className={`flex items-center justify-between gap-2 px-2 py-1.5 ${isImage ? 'bg-white text-slate-700' : ''}`}>
                    <span className="flex min-w-0 items-center gap-1.5 text-xs">
                      <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden />
                      <span className="truncate font-medium">{a.title ?? 'document'}</span>
                      <span className="shrink-0 opacity-60">{formatBytes(a.sizeBytes)}</span>
                    </span>
                    <a
                      href={downloadUrl(a.id, downloadBase)}
                      target="_blank"
                      rel="noreferrer"
                      className={`shrink-0 rounded-lg px-2 py-0.5 text-xs font-semibold ${
                        isClient ? 'bg-white/20 text-white hover:bg-white/30' : 'bg-[#0B5FFF] text-white hover:bg-[#0052E0]'
                      }`}
                    >
                      {isImage ? 'Ouvrir' : 'Ouvrir'}
                    </a>
                  </div>
                </li>
              )
            })}
          </ul>
        )}

        <p className={`mt-0.5 text-[10px] ${isClient ? 'text-white/70' : 'text-slate-500'}`}>
          {pending ? '⏳ En attente de sync · ' : ''}
          {authorLabel} · {fmtDateTime(createdAt)}
        </p>
      </div>
    </div>
  )
}
