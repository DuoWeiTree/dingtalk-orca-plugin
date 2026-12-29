// 个人事件，dws 自己先挡下的：没到时间，不去试；写清楚几点再试，到点试一次。
import { assert } from 'orca/testing'
import { quiet, until } from './box'
import { pc, test } from './events-box'
const CAL = 'user_calendar_event_changed'

for (const state of ['cooldown', 'terminal_hold', 'in_flight']) test(`dws 自己先挡下了（${state}）：写几点再试，到点试一次，不行就停`, async () => {
  const b = await pc({ refuse: [CAL], wait: 2500, state }); await b.set('calendar', true); await b.is('calendar', 'failed'); await b.stop(); await b.start(); const r = await until('写着几点', async () => { const x = await b.row('calendar'); return x.why.startsWith('现在还不能再试') && x }); assert.match(r.why, /^现在还不能再试，\d+:\d\d 会自动再试$/); assert.equal(b.dws.creates(CAL), 1); assert.match(b.logs(), /dws 先挡下了，没到钉钉/)
  await until('停了', async () => (await b.row('calendar')).why === '该组织未开通此事件'); assert.equal(b.dws.creates(CAL), 2); await quiet(3000); assert.equal(b.dws.creates(CAL), 2)
})
