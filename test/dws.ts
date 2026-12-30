// 假的 dws：照真的 1.0.74 的样子说话。登录着谁、下一次登录会怎样，都写在旁边的文件里；收到的命令记在 calls.txt。
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { crc32, deflateRawSync, gzipSync } from 'node:zlib'
import { tmp } from './help'
export const CODE = 'NEVER-LOGGED', ME = { corp_id: 'corp-never-log', corp_name: '假公司', user_id: 'staff-000111', user_name: '小测' }, OTHER = { ...ME, user_id: 'other-never-log', user_name: '小乙' }
type Person = typeof ME
/** 主人在消息里的编号。 */
export const MY = 'me-open'
/** 浏览器登录的网址，跳回来的地址是临时拼的。 */
export const BACK = 'http://127.0.0.1:' + 9 + '/callback', PAGE = 'https://login.dingtalk.com/oauth2/auth?client_id=c&prompt=consent&redirect_uri=' + encodeURIComponent(BACK) + '&response_type=code'
/** next：ok 登成 login 里写的那个人；wait 一直等；别的就照着报错。 */
export type Plan = { /** 取附件时没下载成的。 */ lost?: object[]; in?: Person[]; /** apply 公司没开通，approving 等批准（这两个只有浏览器登录有）。 */ next?: string; login?: Person; banner?: string; status?: object; noVersion?: boolean; until?: string; /** 收事件：refuse 不让收的那几种，retryable 是它说能不能再试（真的也常常不写），busy 是服务器忙；wait 是失败以后本机要等多少毫秒；state 是等的时候报什么；hang 一直连不上；history、mentions 是翻得到的聊天记录，own 是主人自己发出去的，notFull 说没翻完；broken 查什么都报错。 */ refuse?: string[]; retryable?: boolean; wait?: number; busy?: boolean; state?: string; hang?: boolean; history?: object[]; mentions?: object[]; own?: object[]; notFull?: number; broken?: boolean; /** 问「我是谁」：none 不给编号，down 连不上，other 给的是别人；不写就照实给。 */ self?: string; /** 哪个编号是哪个员工，反查用；机器人不在里面。 */ people?: Record<string, string>; /** 反查连不上。 */ noPeople?: boolean; /** 用主人的名义发：refuse 明说不行，pat 缺授权，denied 公司不让，down 没网，lost 发到了但没回应，lost1 只有第一次没回应。 */ send?: string; boxes?: string[]; files?: Record<string, string>; noTitle?: boolean }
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
else if(a[1]==='message'&&a[2]==='send'){const v=(n)=>(a.find((x)=>x.startsWith('--'+n+'='))??'').slice(n.length+3),key=v('idempotency-key'),old=fs.existsSync(F+'.tries')?fs.readFileSync(F+'.tries','utf8').split('\\n').filter((x)=>x===key).length:0;const no=()=>{fs.appendFileSync(F+'.pat',(process.env.DISPLAY??'')+'\\n');err('{"success":false,"code":"'+(s.send==='denied'?'PAT_ORG_POLICY_DENIED':'PAT_MEDIUM_RISK_NO_PERMISSION')+'"}\\n');if(s.send==='pat')try{require('node:child_process').execFileSync('xdg-open',['https://login.dingtalk.com/pat?never-log'])}catch{};process.exit(4)};
const bad=(e)=>{fs.writeSync(1,JSON.stringify({ok:false,outcome:'failure',error:{type:'api',exit_code:1,...e}},null,2)+'\\n');process.exit(1)};
if(v('conversation-id')==='orca-check'){if(s.send==='pat'||s.send==='denied')no();if(s.send==='down')bad({subtype:'connection_refused',message:'dial tcp: connection refused',retryable:true});bad({subtype:'business_error',upstream_code:'NO_CONV',message:'会话不存在'})}
fs.appendFileSync(F+'.tries',key+'\\n');
if(s.send==='pat'||s.send==='denied')no();
if(s.send==='refuse')bad({subtype:'business_error',upstream_code:'NO_RIGHT',message:'不让发'});
if(!old)fs.appendFileSync(F+'.sent',JSON.stringify({to:v('open-dingtalk-id')||v('conversation-id'),single:!!v('open-dingtalk-id'),text:v('content'),key,ai:v('ai-tag')})+'\\n');if(!old&&fs.existsSync(F+'.feed')){const w=s.in.at(-1),to=v('open-dingtalk-id'),c=v('conversation-id')||fs.readFileSync(F+'.feed','utf8').split('\\n').filter(Boolean).map((x)=>JSON.parse(x)).filter((x)=>x.sender_open_dingtalk_id===to).at(-1)?.conversation_id;fs.appendFileSync(F+'.feed',JSON.stringify({type:'user_im_message_receive_'+(to?'o2o_all':'group_all'),event_id:'echo-'+key,timestamp:Date.now(),event_time:Date.now(),message_id:'m-task-'+key,conversation_id:c,sender:w.user_name,sender_open_dingtalk_id:'${MY}',content:v('content')})+'\\n')}if(s.send==='lost'||(s.send==='lost1'&&!old))fail('send request: context deadline exceeded');out({success:true,result:{openTaskId:'task-'+key}})}
else if(a[2]==='query-send-status')out({success:true,result:{openMessageId:'m-'+a.find((x)=>x.startsWith('--open-task-id=')).slice(15),sendStatus:'SUCCESS'}});
else if(s.broken)fail('某个原因');
else if(a[1]==='message'&&/^list-(all|mentions)$/.test(a[2])){const all=(a[2]==='list-all'?s.history:s.mentions)??[],full=!(s.notFull>0);if(!full){s.notFull--;save()}out({paging:{complete:full,hasMore:!full,stopReason:full?'complete':'page_limit'},result:{conversationMessagesList:all},success:true})}
else if(a[2]==='search-advanced')out({success:true,result:{hasMore:false,conversationMessagesList:(s.own??[]).map((m)=>({openConversationId:m.conv??'c1',title:m.title??'',singleChat:true,messages:[{sender:s.in.at(-1).user_name,senderType:'user',sendType:'user',senderId:m.senderOpenDingTalkId,...m,messageAiSendFlag:undefined}]}))},paging:{complete:true}});else if(a[2]==='list-by-ids')out({success:true,result:(s.own??[]).filter((m)=>a[a.indexOf('--msg-ids')+1].split(',').includes(m.openMessageId))});
else if(a[2]==='get-self'){if(s.self==='down')fail('dial tcp: i/o timeout');const w=a[a.indexOf('--profile')+1].split(':');out({success:true,result:[{isAdmin:false,orgEmployeeModel:{corpId:w[0],userId:s.self==='other'?'staff-9':w[1],...(s.self!=='none'&&{openDingTalkId:s.self==='other'?'open-9':'${MY}'}),orgUserName:'x',orgUserMobile:'mobile-never-log'}}]})}
else if(a[2]==='get-by-open-dingtalk-id'){if(s.noPeople)fail('dial tcp: i/o timeout');const u=(s.people??{'${MY}':'${ME.user_id}'})[a[a.indexOf('--id')+1]];out({success:true,...(u&&{user_id:u})})}
else if(a[1]==='+conversation-info'){if(s.noTitle)fail('查不了');out({result:{conversationInfo:{title:'项目群'}},success:true})}
else if(a[1]==='mailbox')out({success:true,result:{emailAccounts:(s.boxes??['me']).map((email)=>({email,type:'ORG',orgName:'x'}))}});
else if(a[0]==='mail')out({success:true,result:{message:{subject:'邮件的标题',body:'邮件的正文',accessToken:'mail-never-log'}}});
else if(a[0]==='calendar')out({success:true,result:{summary:'日程的标题',start:'x'}});
else if(a[1]==='+messages-mget'){const d=a[a.indexOf('--output-dir')+1],l=Object.entries(s.files??{});fs.mkdirSync(d,{recursive:true});for(const [n,t] of l)fs.writeFileSync(d+'/'+n,t);out({resourceDownloads:{downloads:l.map(([n])=>({localPath:d+'/'+n,messageId:'',sizeBytes:1})),failures:s.lost??[]}})}
else if(a[1]==='logout'){s.in=s.in.filter((w)=>w.corp_id+':'+w.user_id!==a[a.indexOf('--profile')+1]);save();console.log('[OK] 已清除认证信息')}
else if(a[1]==='setup')console.log('ok');
else if(a[1]==='login'&&!a.includes('--device')){
if(s.next==='down')fail('dingtalk login failed: 获取 Client ID 失败: sending request: Get "https://mcp.dingtalk.com": context deadline exceeded');
err('\\n🔐 登录钉钉\\n\\n请在浏览器中完成扫码授权。\\n如果浏览器未自动打开，请手动访问:\\n  ${PAGE}\\n\\n⏳ 等待授权中...\\n');let was='',sec=0;
const go=()=>{const n=JSON.parse(fs.readFileSync(F+'.json','utf8')),again=()=>setTimeout(go,40),tell=(t)=>err('\\r⏳ '+t+' ('+(sec+=5)+'s/600s)   ');if(n.next==='wait')return again();
if(n.next==='apply'){if(!was)err('\\n⏳ 该组织尚未开启CLI数据访问权限，请在浏览器中提交授权申请...\\n');else tell('等待提交申请中');was=n.next;return again()}if(n.next==='approving'){tell('等待管理员审批中');return again()}
if(n.next==='ok'){n.in=[...(n.in??[]).filter((w)=>w.corp_id+w.user_id!==n.login.corp_id+n.login.user_id),n.login];fs.writeFileSync(F+'.json',JSON.stringify(n));if(was)err('\\r✅ 权限已开启，继续登录...\\n');out({success:true,message:'登录成功'});return}
err(JSON.stringify({error:{actions:['dws doctor --json'],category:'auth',code:2,message:'dingtalk login failed: '+n.next}},null,2)+'\\n');process.exit(2)};setTimeout(go,30)} // 真的也是这样：报错前面没有换行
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
  return { cli, code: dwsCode(f), set, /** 说过几次要授权，每次告诉了它屏幕在哪没有。 */ asked: (): string[] => (existsSync(f + '.pat') ? readFileSync(f + '.pat', 'utf8').trimEnd().split('\n') : []), /** 用主人的名义真的发出去的；tries 是一共发了几次。 */ sent: (): { to: string; single: boolean; text: string; key: string; ai: string }[] => (existsSync(f + '.sent') ? readFileSync(f + '.sent', 'utf8').trim().split('\n').map((l) => JSON.parse(l) as never) : []), tries: (): number => (existsSync(f + '.tries') ? readFileSync(f + '.tries', 'utf8').trim().split('\n').length : 0), /** 正在收的，各收哪几种。 */ live, /** 去钉钉那里创建过几次。 */ creates: (k: string): number => (existsSync(f + '.creates') ? readFileSync(f + '.creates', 'utf8').split('\n').filter((l) => l.startsWith(k)).length : 0), feed: (x: object): void => appendFileSync(f + '.feed', JSON.stringify(x) + '\n'), inside: (): string[] => ((JSON.parse(readFileSync(f + '.json', 'utf8')) as Plan).in ?? []).map((w) => w.user_name), calls: (): string[] => (existsSync(f + '.calls') ? readFileSync(f + '.calls', 'utf8').trim().split('\n') : []), did: (w: string): string[] => (existsSync(f + '.calls') ? readFileSync(f + '.calls', 'utf8').split('\n').filter((l) => l.startsWith(w)) : []) }
}
const tar = (name: string, body: Buffer): Buffer => { const h = Buffer.alloc(512); h.write(name, 0); h.write('0000755\0', 100); h.write(body.length.toString(8).padStart(11, '0') + '\0', 124); h.write('0', 156); h.write('ustar\0', 257); return Buffer.concat([h, body, Buffer.alloc((512 - body.length % 512) % 512)]) }
/** 现造一个 zip。method：0 不压缩，8 压缩，别的只写个号；flags 1 是加了密；size、crc 可以故意写错；note 是最后那段说明。 */
export function zip(files: { name: string; body: Buffer | string; method?: number; flags?: number; size?: number; crc?: number }[], note = ''): Buffer {
  const parts: Buffer[] = [], list: Buffer[] = []; let at = 0
  for (const f of files) {
    const body = Buffer.from(f.body), m = f.method ?? 8, data = m === 8 ? deflateRawSync(body) : body, name = Buffer.from(f.name), l = Buffer.alloc(30), c = Buffer.alloc(46)
    l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(m, 8); l.writeUInt16LE(name.length, 26); l.writeUInt16LE(4, 28) // 开头这里的附加字段和目录里的不一样长，真的 zip 常这样
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(f.flags ?? 0, 8); c.writeUInt16LE(m, 10); c.writeUInt32LE(f.crc ?? crc32(body), 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(f.size ?? body.length, 24); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(at, 42)
    parts.push(l, name, Buffer.alloc(4), data); list.push(c, name); at += 34 + name.length + data.length
  }
  const dir = Buffer.concat(list), e = Buffer.alloc(22), n = Buffer.from(note); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(dir.length, 12); e.writeUInt32LE(at, 16); e.writeUInt16LE(n.length, 20)
  return Buffer.concat([...parts, dir, e, n])
}
/** npm 的包：里面套着登录工具的压缩包。 */
export const npmPack = (name: string, inner: Buffer): Buffer => gzipSync(Buffer.concat([tar('package/package.json', Buffer.from('{}')), tar(`package/assets/${name}`, inner), Buffer.alloc(1024)]))
/** 里面那层是 tar.gz 的，Linux 和 macOS 是这样。 */
export const tgz = (code: string): Buffer => gzipSync(Buffer.concat([tar('./README.md', Buffer.from('x')), tar('./dws', Buffer.from(code)), Buffer.alloc(1024)]))
/** 假的国内镜像：包里套着一层压缩包，和真的一样。asset 是里面那层，不写就是 tar.gz。 */
export async function fakeMirror(code: string, asset?: { name: string; body: Buffer }) {
  const st = { hits: [] as string[], spoil: false, close: () => {}, base: '' }, pack = npmPack(asset?.name ?? 'dws.tar.gz', asset?.body ?? tgz(code))
  const srv = http.createServer((q, r) => { st.hits.push(q.url!); if (q.url!.endsWith('/latest')) r.end(JSON.stringify({ version: '1.0.74', dist: { tarball: st.base + '/p.tgz', integrity: 'sha512-' + createHash('sha512').update(st.spoil ? 'x' : pack).digest('base64') } })); else r.end(pack) })
  await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok)); st.base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`; st.close = () => { srv.closeAllConnections(); srv.close() }; return st
}
