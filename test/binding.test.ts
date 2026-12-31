import { assert, test } from 'orca/testing'
import { BIND_MINUTES, BIND_TRIES, createBinding } from '../src/binding'
import { inZh } from '../src/text'
const m = (text: string, o = {}) => ({ text, isGroup: false, staffId: 's1', name: '甲', ...o })
const why = (o: ReturnType<ReturnType<typeof createBinding>['offer']>) => (o.kind === 'ignored' ? inZh(o.why) : o.kind)
test('私聊发对口令就绑定；大小写空格不计较；用过就作废', () => {
  const b = createBinding(() => 0), { code } = b.start(); assert.match(code, /^绑定-[A-Z2-9]{8}$/); const r = b.offer(m(` ${code.toLowerCase()} `)); assert.deepEqual(r, { kind: 'bound', owner: { staffId: 's1', name: '甲', boundAt: '1970-01-01T00:00:00.000Z', sure: true } }); assert.equal(why(b.offer(m(code, { staffId: 's2' }))), '没有在等绑定')
})
test('群里发、没有 ID、普通的话、过期，都不算', () => {
  let t = 0; const b = createBinding(() => t), { code } = b.start(); assert.match(why(b.offer(m(code, { isGroup: true }))), /私聊/); assert.match(why(b.offer(m(code, { staffId: '' }))), /ID/); assert.match(why(b.offer(m('在吗'))), /不是口令/); t = BIND_MINUTES * 60000; assert.match(why(b.offer(m(code))), /过期/)
})
test('猜错几次就作废；重新生成后旧口令没用', () => {
  const b = createBinding(() => 0), a = b.start().code; for (let i = 0; i < BIND_TRIES; i++) b.offer(m('绑定-AAAAAAAA')); assert.equal(why(b.offer(m(a))), '没有在等绑定'); const c = b.start().code, d = b.start().code; assert.notEqual(c, d); assert.match(why(b.offer(m(c))), /不对/); assert.equal(why(b.offer(m(d))), 'bound'); b.start(); b.cancel(); assert.equal(why(b.offer(m(d))), '没有在等绑定')
})
