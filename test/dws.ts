// 假的 dws：照真的 1.0.74 的样子说话。登录着谁、下一次登录会怎样，都写在旁边的文件里；收到的命令记在 calls.txt。
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import { tmp } from './help'
export const CODE = 'NEVER-LOGGED', ME = { corp_id: 'corp-never-log', corp_name: '假公司', user_id: 'staff-000111', user_name: '小测' }, OTHER = { ...ME, user_id: 'other-never-log', user_name: '小乙' }
type Person = typeof ME
/** next：ok 登成 login 里写的那个人；wait 一直等；别的就照着报错。 */
export type Plan = { in?: Person[]; next?: string; login?: Person; banner?: string; status?: object; noVersion?: boolean }
export const dwsCode = (state: string): string => `#!/usr/bin/env node
const fs=require('fs'),F=${JSON.stringify(state)},a=process.argv.slice(2),s=JSON.parse(fs.readFileSync(F+'.json','utf8')),save=()=>fs.writeFileSync(F+'.json',JSON.stringify(s)),out=(o)=>console.log(JSON.stringify(o,null,2)),err=(t)=>process.stderr.write(t);
fs.appendFileSync(F+'.calls',a.join(' ')+' | '+['DWS_PROXY','DWS_LANG'].map((k)=>process.env[k]).join(',')+'\\n');s.in??=[];
const fail=(m)=>{err('\\n'+JSON.stringify({error:{actions:['dws doctor --json'],category:'auth',code:2,message:m}},null,2)+'\\n');process.exit(2)};
if(a[0]==='version'){if(s.noVersion)fail('坏的');out({version:'v1.0.74'})}
else if(a[1]==='status'){const w=s.in.at(-1);out(s.status??(w?{success:true,authenticated:true,refresh_token_valid:true,...w}:{success:true,authenticated:false,message:'未登录'}))}
else if(a[1]==='logout'){s.in=s.in.filter((w)=>w.corp_id+':'+w.user_id!==a[a.indexOf('--profile')+1]);save();console.log('[OK] 已清除认证信息')}
else if(a[1]==='setup')console.log('ok');
else if(a[1]==='login'){
if(s.next==='down')fail('device authorization failed: 获取 Client ID 失败: fetch client ID failed after 3 attempts: sending request: Get "https://mcp.dingtalk.com": dial tcp: lookup mcp.dingtalk.com: no such host');
err('● Step 1: 请求设备授权码...\\n\\n  授权码: ${CODE}\\n  授权码将在 900 秒后过期。\\n\\n  授权链接（已填入授权码）：\\nhttps://login.dingtalk.com/verify?user_code=${CODE}\\n\\n  手动输入授权码的链接：\\nhttps://login.dingtalk.com/verify\\n\\n● Step 2: 等待用户授权...\\n  (每 2 秒轮询一次)\\n\\n  ● [1] 轮询中... (2s) ');
const go=()=>{const n=JSON.parse(fs.readFileSync(F+'.json','utf8'));if(n.next==='wait'){err('等待用户授权...\\n  ● [2] 轮询中... ');return setTimeout(go,40)}if(n.next==='lost'){err('网络错误，继续重试...\\n');return setTimeout(go,40)}
if(n.next==='ok'){n.in=[...(n.in??[]).filter((w)=>w.corp_id+w.user_id!==n.login.corp_id+n.login.user_id),n.login];fs.writeFileSync(F+'.json',JSON.stringify(n));err('授权成功!\\n');out({success:true,message:'登录成功'});return}
err('授权成功!\\n'+(n.banner??''));fail('device authorization failed: '+n.next)};setTimeout(go,30)}
else fail('不认识的命令 '+a.join(' '))
`
export function fakeDws(plan: Plan = {}) {
  const dir = tmp(), cli = path.join(dir, 'fake-dws'), f = path.join(dir, 'state'); const set = (p: Plan): void => writeFileSync(f + '.json', JSON.stringify({ ...(existsSync(f + '.json') ? JSON.parse(readFileSync(f + '.json', 'utf8')) as Plan : {}), ...p }))
  set({ next: 'wait', login: ME, ...plan }); writeFileSync(cli, dwsCode(f), { mode: 0o755 })
  return { cli, code: dwsCode(f), set, inside: (): string[] => ((JSON.parse(readFileSync(f + '.json', 'utf8')) as Plan).in ?? []).map((w) => w.user_name), calls: (): string[] => (existsSync(f + '.calls') ? readFileSync(f + '.calls', 'utf8').trim().split('\n') : []), did: (w: string): string[] => (existsSync(f + '.calls') ? readFileSync(f + '.calls', 'utf8').split('\n').filter((l) => l.startsWith(w)) : []) }
}
const tar = (name: string, body: Buffer): Buffer => { const h = Buffer.alloc(512); h.write(name, 0); h.write('0000755\0', 100); h.write(body.length.toString(8).padStart(11, '0') + '\0', 124); h.write('0', 156); h.write('ustar\0', 257); return Buffer.concat([h, body, Buffer.alloc((512 - body.length % 512) % 512)]) }
/** 假的国内镜像：包里套着一层压缩包，和真的一样。 */
export async function fakeMirror(code: string) {
  const st = { hits: [] as string[], spoil: false, close: () => {}, base: '' }, inner = gzipSync(Buffer.concat([tar('./README.md', Buffer.from('x')), tar('./dws', Buffer.from(code)), Buffer.alloc(1024)])), pack = gzipSync(Buffer.concat([tar('package/package.json', Buffer.from('{}')), tar('package/assets/dws.tar.gz', inner), Buffer.alloc(1024)]))
  const srv = http.createServer((q, r) => { st.hits.push(q.url!); if (q.url!.endsWith('/latest')) r.end(JSON.stringify({ version: '1.0.74', dist: { tarball: st.base + '/p.tgz', integrity: 'sha512-' + createHash('sha512').update(st.spoil ? 'x' : pack).digest('base64') } })); else r.end(pack) })
  await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok)); st.base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`; st.close = () => { srv.closeAllConnections(); srv.close() }; return st
}
