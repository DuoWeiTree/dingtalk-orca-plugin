import { assert, test } from 'orca/testing'
import { mayTalk } from '../src/access'
import { newBinding } from '../src/config'
import type { Who } from '../src/fields'
const b = (who: Who, o = {}) => { const x = newBinding('x'); return { owner: { staffId: 's1', name: '甲', boundAt: '' }, access: { ...x.access, who, reply: '不在范围', list: [{ staffId: 's2', name: '乙' }], ...o } } }
const who = (x: ReturnType<typeof b>) => ['s1', 's2', 's3', ''].map((id) => { const r = mayTalk(x, id); return r.allowed ? (r.isOwner ? '主人' : '可以') : r.reply })
test('谁可以找它：三种范围各放行谁；主人总是可以，而且会标明是主人', () => {
  assert.deepEqual(who(b('owner')), ['主人', '不在范围', '不在范围', '不在范围']); assert.deepEqual(who(b('list')), ['主人', '可以', '不在范围', '不在范围']); assert.deepEqual(who(b('everyone')), ['主人', '可以', '可以', '可以'])
})
test('范围外选了不回就是不回；还没绑定主人时，谁都不会被当成主人', () => {
  assert.deepEqual(who(b('owner', { outside: 'silent' })), ['主人', null, null, null]); const x = { ...newBinding('x'), owner: null }; assert.deepEqual(['', 's1'].map((id) => mayTalk(x, id).allowed), [false, false]); assert.equal(mayTalk({ ...x, owner: { staffId: '', name: '', boundAt: '' } }, '').allowed, false)
})
