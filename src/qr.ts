import qrcode from './vendor/qrcode.mjs'
const EDGE = 4 // 四周留 4 格空白，少了有的手机扫不出来
/** 把扫码地址变成一条 SVG 路径，在本机算，不发给任何外部网站。每一格是 1×1。 */
export function qrPath(text: string): { size: number; path: string } {
  const q = qrcode(0, 'M'); q.addData(text); q.make(); const n = q.getModuleCount(); let path = ''
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { let len = 0; while (x + len < n && q.isDark(y, x + len)) len++; if (len) { path += `M${x + EDGE} ${y + EDGE}h${len}v1h-${len}z`; x += len } }
  return { size: n + EDGE * 2, path }
}
