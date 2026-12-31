import { assert, test } from 'orca/testing'
import { isOwner, mayGetFiles } from '../src/access'
import { newBinding } from '../src/config'
import type { Files } from '../src/fields'
const b = (files: Files) => ({ owner: { staffId: 's1', name: '甲', boundAt: '' }, access: { files, list: [{ staffId: 's2', name: '乙' }] } }), ALL = ['s1', 's2', 's3', '']
test('谁是主人：只认钉钉给的编号；没有主人、编号是空的，都不算', () => {
  assert.deepEqual(ALL.map((id) => isOwner(b('list'), id)), [true, false, false, false]); const x = newBinding('x'); assert.deepEqual(['', 's1'].map((id) => isOwner(x, id)), [false, false]); assert.equal(isOwner({ owner: { staffId: '', name: '', boundAt: '' } }, ''), false)
})
test('谁可以让它发文件：主人总可以；名单里的人选了才可以；别人都不行', () => {
  assert.deepEqual(ALL.map((id) => mayGetFiles(b('list'), id)), [true, true, false, false]); assert.deepEqual(ALL.map((id) => mayGetFiles(b('owner'), id)), [true, false, false, false])
})
