import path from 'node:path';
import { realpath, stat } from 'node:fs/promises';

export async function resolveDocument(root: string, relative: string) {
  if (!relative || path.isAbsolute(relative) || relative.split(/[\\/]/).includes('..')) throw new Error('不允许读取该路径');
  const base = await realpath(root);
  const candidate = await realpath(path.resolve(base, relative));
  if (!candidate.startsWith(base + path.sep) || !['.md', '.csv'].includes(path.extname(candidate).toLowerCase())) throw new Error('不允许读取该路径');
  const info = await stat(candidate);
  if (!info.isFile() || info.size > 2_000_000) throw new Error('文件过大或不是普通文档');
  return candidate;
}

const IMAGE_TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif' };
export async function resolveImage(root: string, relative: string) {
  if (!relative || path.isAbsolute(relative) || relative.split(/[\\/]/).some((part) => part.startsWith('.'))) throw new Error('不允许读取该附件');
  const base = await realpath(root);
  const file = await realpath(path.resolve(base, relative));
  const mime = IMAGE_TYPES[path.extname(file).toLowerCase()];
  const info = await stat(file);
  if (!file.startsWith(base + path.sep) || !mime || !info.isFile() || info.size > 12_000_000) throw new Error('附件格式或路径不支持');
  return { file, mime };
}
