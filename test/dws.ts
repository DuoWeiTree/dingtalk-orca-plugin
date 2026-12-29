// 假的 dws：照真的 1.0.74 的样子说话。登录着谁、下一次登录会怎样，都写在旁边的文件里；收到的命令记在 calls.txt。
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import { tmp } from './help'
export const CODE = 'NEVER-LOGGED', ME = { corp_id: 'corp-never-log', corp_name: '假公司', user_id: 'staff-000111', user_name: '小测' }, OTHER = { ...ME, user_id: 'other-never-log', user_name: '小乙' }
type Person = typeof ME
/** next：ok 登成 login 里写的那个人；wait 一直等；别的就照着报错。 */
export type Plan = { in?: Person[]; next?: string; login?: Person; banner?: string; status?: object; noVersion?: boolean; until?: string; /** 收事件：refuse 不让收的那几种，retryable 是它说能不能再试（真的也常常不写），busy 是服务器忙；wait 是失败以后本机要等多少毫秒；state 是等的时候报什么；hang 一直连不上；history、mentions 是翻得到的聊天记录，notFull 说没翻完；broken 查什么都报错。 */ refuse?: string[]; retryable?: boolean; wait?: number; busy?: boolean; state?: string; hang?: boolean; history?: object[]; mentions?: object[]; notFull?: number; broken?: boolean; boxes?: string[]; files?: Record<string, string> }
export const dwsCode = (state: string): string => `#!/usr/bin/env node
const fs=require('fs'),F=${JSON.stringify(state)},a=process.argv.slice(2),s=JSON.parse(fs.readFileSync(F+'.json','utf8')),save=()=>fs.writeFileSync(F+'.json',JSON.stringify(s)),out=(o)=>console.log(JSON.stringify(o,null,2)),err=(t)=>process.stderr.write(t);
fs.appendFileSync(F+'.calls',a.join(' ')+' | '+['DWS_PROXY','DWS_LANG'].map((k)=>process.env[k]).join(',')+'\\n');s.in??=[];
const fail=(m)=>{err('\\n'+JSON.stringify({error:{actions:['dws doctor --json'],category:'auth',code:2,message:m}},null,2)+'\\n');process.exit(2)};
if(a[0]==='version'){if(s.noVersion)fail('坏的');out({version:'v1.0.74'})}
else if(a[1]==='status'){const w=s.in.at(-1);out(s.status??(w?{success:true,authenticated:true,refresh_token_valid:true,refresh_expires_at:s.until,...w}:{success:true,authenticated:false,message:'未登录'}))}
else if(a[0]==='event'){
const keys=a.slice(2).filter((k)=>/^user_/.test(k)),e=(m)=>err('[event] '+m+'\\n'),tr=(state)=>e('transport '+JSON.stringify({observed:true,state,source:'inferred',reconnect_count:0}));
if(!s.in.length){err(JSON.stringify({error:{category:'internal',code:5,message:'event consume --as user: load access token: organization not found'}},null,2)+'\\n');process.exit(5)}
const book=(k)=>F+'.cool.'+k,miss=(o,at)=>{err(JSON.stringify({error:{category:'api',code:1,next_retry_at:new Date(at).toISOString(),operation:'event.consume.personal.subscribe',retry_after_seconds:Math.ceil((at-Date.now())/1000),...o}},null,2)+'\\n');process.exit(1)};
for(const k of keys){const t=fs.existsSync(book(k))?Number(fs.readFileSync(book(k),'utf8')):0,w=s.state??'cooldown';if(t>Date.now())miss({message:'event consume --as user: personal event: subscription attempt '+w+' until '+new Date(t).toISOString(),reason:'personal_subscription_'+w},t)}
for(const k of keys){const no=(s.refuse??[]).includes(k),at=Date.now()+(s.wait??30000);fs.appendFileSync(F+'.creates',k+' '+Date.now()+'\\n');if(no||s.hang){fs.writeFileSync(book(k),String(at));const p='event consume --as user: '+(keys.length>1?'create subscription for '+k+': ':'');miss(no?s.busy?{message:p+'HTTP_503: Service Unavailable',reason:'personal_subscription_transient_http',server_error_code:'HTTP_503',retryable:true}:{message:p+'EVENT_NOT_OPEN: 该组织未开通此事件',reason:'personal_subscription_unknown',server_error_code:'EVENT_NOT_OPEN',retryable:s.retryable}:{message:p+'personal event: send request: dial tcp: i/o timeout',reason:'personal_subscription_network',retryable:true},at)}fs.rmSync(book(k),{force:true})}
let at=fs.existsSync(F+'.feed')?fs.statSync(F+'.feed').size:0;for(const k of keys)e('subscription event_key='+k+' subscribe_id=sub');e('ready event_count='+keys.length+' bus_pid=1');tr('connecting');setTimeout(()=>tr('connected'),20);
fs.appendFileSync(F+'.live','+'+process.pid+' '+keys.join(',')+'\\n');const bye=(c)=>{fs.appendFileSync(F+'.live','-'+process.pid+'\\n');process.exit(c)};process.stdin.resume();process.stdin.on('end',()=>{e('stdin closed');bye(0)});process.on('SIGTERM',()=>bye(0));
setInterval(()=>{if(!fs.existsSync(F+'.feed'))return;const t=fs.readFileSync(F+'.feed');if(t.length<=at)return;const l=t.subarray(at).toString().split('\\n').filter(Boolean);at=t.length;for(const x of l){const j=JSON.parse(x);if(j.say)tr(j.say);else if(j.die)bye(0);else if(keys.includes(j.type))process.stdout.write(x+'\\n')}},15)}
else if(s.broken)fail('某个原因');
else if(a[1]==='message'&&/^list-/.test(a[2])){const all=(a[2]==='list-all'?s.history:s.mentions)??[],full=!(s.notFull>0);if(!full){s.notFull--;save()}out({paging:{complete:full,hasMore:!full,stopReason:full?'complete':'page_limit'},result:{conversationMessagesList:all},success:true})}
else if(a[1]==='mailbox')out({success:true,result:{emailAccounts:(s.boxes??['me']).map((email)=>({email,type:'ORG',orgName:'x'}))}});
else if(a[0]==='mail')out({success:true,result:{message:{subject:'邮件的标题',body:'邮件的正文',accessToken:'mail-never-log'}}});
else if(a[0]==='calendar')out({success:true,result:{summary:'日程的标题',start:'x'}});
else if(a[1]==='+messages-mget'){const d=a[a.indexOf('--output-dir')+1],l=Object.entries(s.files??{});fs.mkdirSync(d,{recursive:true});for(const [n,t] of l)fs.writeFileSync(d+'/'+n,t);out({resourceDownloads:{downloads:l.map(([n])=>({localPath:d+'/'+n,messageId:'',sizeBytes:1})),failures:[]}})}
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
  const live = (): string[] => { const on = new Map<string, string>(); if (existsSync(f + '.live')) for (const l of readFileSync(f + '.live', 'utf8').split('\n').filter(Boolean)) { const [p, k] = l.slice(1).split(' '); if (l[0] === '+') on.set(p!, k!); else on.delete(p!) } return [...on.values()] }
  return { cli, code: dwsCode(f), set, /** 正在收的，各收哪几种。 */ live, /** 去钉钉那里创建过几次。 */ creates: (k: string): number => (existsSync(f + '.creates') ? readFileSync(f + '.creates', 'utf8').split('\n').filter((l) => l.startsWith(k)).length : 0), feed: (x: object): void => appendFileSync(f + '.feed', JSON.stringify(x) + '\n'), inside: (): string[] => ((JSON.parse(readFileSync(f + '.json', 'utf8')) as Plan).in ?? []).map((w) => w.user_name), calls: (): string[] => (existsSync(f + '.calls') ? readFileSync(f + '.calls', 'utf8').trim().split('\n') : []), did: (w: string): string[] => (existsSync(f + '.calls') ? readFileSync(f + '.calls', 'utf8').split('\n').filter((l) => l.startsWith(w)) : []) }
}
const tar = (name: string, body: Buffer): Buffer => { const h = Buffer.alloc(512); h.write(name, 0); h.write('0000755\0', 100); h.write(body.length.toString(8).padStart(11, '0') + '\0', 124); h.write('0', 156); h.write('ustar\0', 257); return Buffer.concat([h, body, Buffer.alloc((512 - body.length % 512) % 512)]) }
/** 假的国内镜像：包里套着一层压缩包，和真的一样。 */
export async function fakeMirror(code: string) {
  const st = { hits: [] as string[], spoil: false, close: () => {}, base: '' }, inner = gzipSync(Buffer.concat([tar('./README.md', Buffer.from('x')), tar('./dws', Buffer.from(code)), Buffer.alloc(1024)])), pack = gzipSync(Buffer.concat([tar('package/package.json', Buffer.from('{}')), tar('package/assets/dws.tar.gz', inner), Buffer.alloc(1024)]))
  const srv = http.createServer((q, r) => { st.hits.push(q.url!); if (q.url!.endsWith('/latest')) r.end(JSON.stringify({ version: '1.0.74', dist: { tarball: st.base + '/p.tgz', integrity: 'sha512-' + createHash('sha512').update(st.spoil ? 'x' : pack).digest('base64') } })); else r.end(pack) })
  await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok)); st.base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`; st.close = () => { srv.closeAllConnections(); srv.close() }; return st
}
