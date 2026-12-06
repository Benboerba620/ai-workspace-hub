/** Resolve Markdown references against the current document, never above the workspace. */
export function localReference(document: string, reference: string): { path: string; hash: string } | null {
  try {
    if (!reference || /^[a-z][a-z\d+.-]*:/i.test(reference) || reference.startsWith('//') || reference.includes('\\')) return null;
    const [withoutHash, fragment = ''] = reference.split('#', 2);
    const raw = decodeURIComponent(withoutHash.split('?')[0]);
    if (raw.includes('\0') || raw.includes('\\') || /^[a-z]:/i.test(raw)) return null;
    const parts = raw.startsWith('/') ? [] : document.split('/').slice(0, -1);
    if (!raw) return { path: document, hash: decodeURIComponent(fragment) };
    for (const part of raw.split('/')) {
      if (!part || part === '.') continue;
      if (part === '..') { if (!parts.length) return null; parts.pop(); }
      else { if (part.startsWith('.')) return null; parts.push(part); }
    }
    return parts.length ? { path: parts.join('/'), hash: decodeURIComponent(fragment) } : null;
  } catch { return null; }
}
