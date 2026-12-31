'use client'

/**
 * Phase 8K-B2 (P0-3.a) — rendu markdown sécurisé des réponses de l'assistant.
 *
 * Sécurité (obligatoire B2 §5) :
 *  - HTML brut JAMAIS rendu : react-markdown (sans rehype-raw) échappe les
 *    balises (`<script>alert(1)</script>` s'affiche comme du TEXTE inerte) ;
 *  - aucun `dangerouslySetInnerHTML` nulle part ;
 *  - liens → target="_blank" + rel="noopener noreferrer nofollow" ;
 *  - images DÉSACTIVÉES (le contexte est numérique — aucune image attendue) :
 *    le texte alternatif est affiché, jamais chargé ;
 *  - react-markdown neutralise aussi les URI dangereuses (javascript: etc.)
 *    via son urlTransform par défaut.
 *
 * Rendu (remark-gfm) : **gras**, *italique*, listes, tableaux GFM, code blocks.
 */
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

export function MarkdownMessage({ content }: { content: string }) {
  return (
    <div className="space-y-2 break-words text-slate-800" data-testid="assistant-markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="font-semibold text-[#0B5FFF] underline decoration-[#0B5FFF]/40 underline-offset-2 hover:decoration-[#0B5FFF]"
            >
              {children}
            </a>
          ),
          img: ({ alt }) =>
            alt ? <span className="text-xs italic text-slate-500">[image désactivée&nbsp;: {alt}]</span> : null,
          p: ({ children }) => <p className="leading-relaxed">{children}</p>,
          strong: ({ children }) => <strong className="font-semibold text-slate-900">{children}</strong>,
          em: ({ children }) => <em className="italic">{children}</em>,
          ul: ({ children }) => <ul className="list-disc space-y-1 pl-5">{children}</ul>,
          ol: ({ children }) => <ol className="list-decimal space-y-1 pl-5">{children}</ol>,
          li: ({ children }) => <li className="leading-relaxed">{children}</li>,
          h1: ({ children }) => <p className="text-base font-semibold text-slate-900">{children}</p>,
          h2: ({ children }) => <p className="text-sm font-semibold text-slate-900">{children}</p>,
          h3: ({ children }) => <p className="text-sm font-semibold text-slate-800">{children}</p>,
          blockquote: ({ children }) => (
            <blockquote className="border-l-4 border-slate-300 pl-3 text-slate-600">{children}</blockquote>
          ),
          pre: ({ children }) => (
            <pre className="overflow-x-auto rounded-xl bg-slate-900 p-3 font-mono text-xs leading-relaxed text-slate-100 [&_code]:bg-transparent [&_code]:px-0 [&_code]:py-0 [&_code]:text-slate-100">
              {children}
            </pre>
          ),
          code: ({ children }) => (
            <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[0.8em] text-slate-800">{children}</code>
          ),
          table: ({ children }) => (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">{children}</table>
            </div>
          ),
          th: ({ children }) => (
            <th className="border border-slate-300 bg-slate-50 px-2 py-1 text-left font-semibold text-slate-700">{children}</th>
          ),
          td: ({ children }) => <td className="border border-slate-300 px-2 py-1">{children}</td>,
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  )
}
