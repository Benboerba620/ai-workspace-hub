import { useState } from 'react';
import { localReference } from '../lib/document-links';
export function ReaderImage({ document, source, alt }: { document: string; source: string; alt: string }) {
  const [failed, setFailed] = useState(false);
  const remote = /^https?:\/\//i.test(source);
  const resolved = !remote && localReference(document, source);
  const src = remote ? source : resolved ? `/api/asset?doc=${encodeURIComponent(document)}&ref=${encodeURIComponent(source)}` : '';
  if (!src || failed) return <output className="hub-image-error">图片暂不可用：{alt || source}。请核对附件路径或连接。</output>;
  return <figure className="hub-reader-figure"><a href={src} target="_blank" rel="noopener noreferrer" aria-label={`打开原图：${alt || '附件'}`}><img src={src} alt={alt} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)}/></a>{alt && <figcaption>{alt}</figcaption>}</figure>;
}
