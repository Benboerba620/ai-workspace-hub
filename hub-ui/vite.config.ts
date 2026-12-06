import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/postcss';
import { fileURLToPath } from 'node:url';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { readFile, realpath, stat } from 'node:fs/promises';
import { defineConfig, type Plugin, type ViteDevServer, type PreviewServer } from 'vite';
import { resolveDocument, resolveImage } from './lib/local-files.ts';
import { readCockpitFile, readCockpitSummary, readCockpitMarket, readCockpitLibrary, readCockpitRelated } from './lib/cockpit-client.ts';
import { readWorkspace } from './lib/workspace-reader.ts';
import { localReference } from './lib/document-links.ts';
import { relatedDocuments } from './lib/related-documents.ts';
import { readMarket } from './lib/market-reader.ts';
import { readValueSignals } from './lib/value-reversion.ts';

const defaultRoot = fileURLToPath(new URL('./sample-workspace', import.meta.url));
let workspaceRoot = process.env.HUB_WORKSPACE_ROOT ? path.resolve(process.env.HUB_WORKSPACE_ROOT) : defaultRoot;
const cockpitUrl = process.env.HUB_COCKPIT_URL || '';
const attachmentRoot = process.env.HUB_COCKPIT_WORKSPACE_ROOT || '';
function send(response: ServerResponse, status: number, data: unknown) {
  response.statusCode = status;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('Cache-Control', 'no-store');
  response.end(JSON.stringify(data));
}
async function body(request: IncomingMessage): Promise<Record<string, unknown>> {
  let source = '';
  for await (const chunk of request) { source += chunk.toString(); if (source.length > 16000) throw new Error('请求过大'); }
  const value: unknown = JSON.parse(source || '{}');
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('请求格式无效');
  return value as Record<string, unknown>;
}
function install(server: ViteDevServer | PreviewServer) {
  server.middlewares.use('/api', async (request, response) => {
    const host = request.headers.host || '';
    if (request.headers['sec-fetch-site'] === 'cross-site' || !['localhost', '127.0.0.1'].includes(host.split(':')[0]) || (request.headers.origin && request.headers.origin !== `http://${host}`)) {
      send(response, 403, { error: '只接受本机同源请求' }); return;
    }
    const url = new URL(request.url || '/', 'http://localhost');
    if (!['/settings','/workspace','/market','/library','/file','/cockpit-summary','/cockpit-file','/related','/asset','/signals'].includes(url.pathname)) {
      send(response, 404, { error: '接口不存在' }); return;
    }
    if (request.method !== 'GET' && !(url.pathname === '/settings' && request.method === 'POST')) {
      send(response, 405, { error: '此接口只读' }); return;
    }
    try {
      if (url.pathname === '/settings') {
        if (request.method === 'POST') {
          if (!request.headers['content-type']?.startsWith('application/json')) { send(response, 415, { error: '需要 JSON 请求' }); return; }
          if (cockpitUrl) throw new Error('已连接 Cockpit，工作区切换未启用');
          const input = await body(request);
          const target = input.demo === true ? defaultRoot : typeof input.path === 'string' ? input.path : '';
          if (!path.isAbsolute(target)) throw new Error('请输入完整路径');
          const resolved = await realpath(target);
          if (!(await stat(path.join(resolved, 'workspace/workspace-config.md'))).isFile()) throw new Error('不是 Hub 工作区');
          workspaceRoot = resolved;
        }
        send(response, 200, { rootPath: workspaceRoot, cockpitUrl, writesEnabled: false });
      } else if (url.pathname === '/related') {
        const ticker = (url.searchParams.get('ticker') || '').trim();
        if (!ticker || ticker.length > 32 || !/^[a-zA-Z0-9.^=-]+$/.test(ticker)) throw new Error('标的代码无效');
        const name = (url.searchParams.get('name') || '').slice(0,100);
        send(response, 200, cockpitUrl ? await readCockpitRelated(cockpitUrl, ticker) : await relatedDocuments(workspaceRoot, ticker, name));
      } else if (url.pathname === '/asset') {
        const root = cockpitUrl ? attachmentRoot : workspaceRoot;
        if (!root) throw new Error('未配置驾驶舱附件目录');
        const doc = url.searchParams.get('doc') || '';
        await resolveDocument(root, doc);
        const resolved = localReference(doc, url.searchParams.get('ref') || '');
        if (!resolved) throw new Error('附件路径无效');
        const { file, mime } = await resolveImage(root, resolved.path);
        response.setHeader('Content-Type', mime);
        response.setHeader('X-Content-Type-Options', 'nosniff');
        response.setHeader('Cache-Control', 'no-store');
        response.end(await readFile(file));
      } else if (url.pathname === '/signals') {
        send(response, 200, await readValueSignals(workspaceRoot));
      } else if (url.pathname === '/workspace') {
        send(response, 200, await readWorkspace(workspaceRoot));
      } else if (url.pathname === '/market') {
        send(response, 200, cockpitUrl ? await readCockpitMarket(cockpitUrl) : await readMarket(workspaceRoot));
      } else if (url.pathname === '/library') {
        const query = url.searchParams.get('q') || '';
        if (cockpitUrl) send(response, 200, await readCockpitLibrary(cockpitUrl, query));
        else {
          const snapshot = await readWorkspace(workspaceRoot);
          const rows = snapshot.latest.filter((item) => `${item.title} ${item.path}`.toLowerCase().includes(query.toLowerCase()));
          send(response, 200, { total: rows.length, docs: rows.map((item) => ({ title: item.title, path: item.path, group: item.kind, date: item.updatedAt, status: item.status })) });
        }
      } else if (url.pathname === '/cockpit-summary') {
        send(response, 200, cockpitUrl ? await readCockpitSummary(cockpitUrl) : { connected: false, checkedAt: new Date().toISOString(), baseUrl: '' });
      } else if (url.pathname === '/cockpit-file') {
        if (!cockpitUrl) throw new Error('未启用 Cockpit');
        send(response, 200, await readCockpitFile(url.searchParams.get('path') || '', cockpitUrl));
      } else {
        if (cockpitUrl) throw new Error('当前仅显示 Cockpit 材料');
        const relative = url.searchParams.get('path') || '';
        const file = await resolveDocument(workspaceRoot, relative);
        send(response, 200, { path: relative, title: path.basename(file), content: await readFile(file, 'utf8') });
      }
    } catch (error) { send(response, 400, { error: error instanceof Error ? error.message : '读取失败' }); }
  });
}
const api: Plugin = { name: 'hub-read-only-api', configureServer: install, configurePreviewServer: install };
export default defineConfig({
  css: { postcss: { plugins: [tailwindcss()] } },
  resolve: { alias: { '@': fileURLToPath(new URL('.', import.meta.url)) } },
  server: { host: '127.0.0.1', port: 3000, strictPort: true },
  preview: { host: '127.0.0.1', port: 3000, strictPort: true },
  plugins: [react(), api],
});
