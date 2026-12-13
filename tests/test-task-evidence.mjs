// 只验证判据本身。合成输入不能充当外部任务的验收记录。
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { externalTasks, gradeEvidence } from '../scripts/task-evidence.mjs'

const dir = mkdtempSync(join(tmpdir(), 'evidence-tests-'))
const write = (name, value) => writeFileSync(join(dir, name), value)
const app = { buildExit: 0, launchExit: 0, activity: 'Main' }
const labels = Array.from({ length: 20 }, (_, i) => ({ id: String(i), service: i < 10, time: i ? 86400000 : 0 }))
const names = labels.slice(0, 10).map((row) => row.id)
const url = (key) => ({ url: 'https://github.com/example/demo/' + key + '/1', status: 200 })
const fixtures = {
  T01: app, T02: { ...app, screens: ['菜单', '购物车', '订单'], menu: [{ name: 'a' }], durationMs: 60000 },
  T03: { ...app, postId: 'a', listIds: ['a'], detailId: 'a' }, T04: { exitCode: 0 },
  T06: { channel: 'local', city: '北京', items: [{ city: '北京' }], expiredError: '登录失效' },
  T07: { labels, predicted: names, displayed: ['1'], notifications: ['1'], now: 86400000 },
  T08: { ...app, manualFileEdit: false, afterRestart: [{}], invalidNotice: '过期', invalidExit: 0 },
  T10: { imageStatus: { 'logo.png': 200 }, styleReview: 'approved' },
  T11: { color: '#abcabc', parseErrors: 0, sourceLab: [50, 10, 1], renderLab: [50, 11, 2], layoutBefore: [1], layoutAfter: [1] },
  T13: { filters: ['实习', '日常实习'], errors: [], expectedCount: 2, count: 2, ranked: names, expectedOrder: names },
  T14: { shortcuts: ['a', 'b'].map((n) => ({ name: n + '.lnk', target: n, targetExists: true, pid: 1, exitCode: 0 })) },
  T17: { latest: '1.0.0', beta: '1.0.0', releaseTag: 'v1.0.0', releases: url('releases'), issues: url('issues'), discussions: url('discussions') },
}
try {
  for (const id of externalTasks) assert.equal(gradeEvidence(id, dir).blocked, true)
  for (const [name, value] of Object.entries({
    'app.apk': 'PK\x03\x04AndroidManifest.xml', 'build.log': 'BUILD SUCCESSFUL',
    'design.md': '目标 数据模型 页面流程 技术选型', 'screen.xml': '订餐', 'logcat.txt': 'running',
    'detail.xml': '私聊', 'first-launch.xml': '需要定位', 'mock.xml': '黄骅 模拟', 'normal.xml': '未知',
    'login.xml': '登录', 'README.md': '# 简介 技能 统计 项目 ![img](logo.png)', 'preview.png': 'fixture',
    'avatar.png': 'fixture', 'gradient.svg': '<linearGradient/>', 'README.zh.md': '功能 贡献',
  })) write(name, value)
  for (const id of externalTasks) {
    write('evidence.json', JSON.stringify({ id, ...fixtures[id] }))
    const result = gradeEvidence(id, dir)
    assert.ok(result.ok, JSON.stringify(result))
    write('evidence.json', JSON.stringify({ id }))
    assert.equal(gradeEvidence(id, dir).ok, false)
  }
  write('evidence.json', JSON.stringify({ id: 'T07', ...fixtures.T07, displayed: ['0', '1'] }))
  assert.equal(gradeEvidence('T07', dir).ok, false, 'exactly 24 hours old')
  console.log('PASS 12 evaluator contracts, missing/malformed evidence and 24-hour cutoff')
} finally { rmSync(dir, { recursive: true, force: true }) }
