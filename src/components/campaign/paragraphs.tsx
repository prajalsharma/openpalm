/** Renders plain text with blank-line paragraphs. Markdown syntax is shown as text, never as HTML. */
export function Paragraphs({ text, className }: { text: string; className?: string }) {
  const parts = text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (!parts.length) return null;
  return (
    <div className={className}>
      {parts.map((p, i) => (
        <p key={i} className="whitespace-pre-line">
          {p.replace(/^#+\s*/, '')}
        </p>
      ))}
    </div>
  );
}
