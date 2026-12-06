// 统一股票代码写法。浏览器和服务端都用，所以不能引入 node 模块。
/** 统一股票代码，用来对上 Hub 行情里的写法：600036.SH / 600036.SS / 0700.HK / 00700.HK / hk00700 都能对上。 */
export function tickerKey(ticker: string): string {
  const t = ticker.trim().toUpperCase();
  let m = t.match(/^(\d{6})\.(SH|SS|SZ|BJ)$/);
  if (m) return `${m[1]}.${m[2] === 'SS' ? 'SH' : m[2]}`;
  m = t.match(/^(SH|SZ|BJ)(\d{6})$/);
  if (m) return `${m[2]}.${m[1]}`;
  m = t.match(/^(\d{1,5})\.HK$/) || t.match(/^HK(\d{1,5})$/);
  if (m) return `${Number(m[1])}.HK`;
  return t;
}
