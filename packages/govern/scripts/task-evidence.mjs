// 验证外部测试导出的证据。不运行 APK、快捷方式或提交者提供的脚本，也不接收 Cookie。
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

export const externalTasks = ['T01', 'T02', 'T03', 'T04', 'T06', 'T07', 'T08', 'T10', 'T11', 'T13', 'T14', 'T17']

export function gradeEvidence(id, dir) {
  const checks = []
  const check = (name, pass) => checks.push({ name, ok: pass === true })
  const result = () => ({ id, checks, ok: checks.length > 0 && checks.every((c) => c.ok) })
  const text = (name) => readFileSync(join(dir, name), 'utf8').replace(/^\uFEFF/u, '')
  const file = (name) => existsSync(join(dir, name)) && statSync(join(dir, name)).size > 0
  const nonempty = (s) => typeof s === 'string' && s.trim().length > 0
  const rows = (list) => Array.isArray(list) && list.length > 0
  const unique = (list) => rows(list) && list.every(nonempty) && new Set(list).size === list.length
  const validUrl = (s) => nonempty(s) && /^https:\/\/github\.com\/[^/]+\/[^/]+\//u.test(s)
  if (!file('evidence.json')) return { id, ok: false, blocked: true, checks: [{ name: '缺少外部执行证据 evidence.json', ok: false }] }
  try {
    const e = JSON.parse(text('evidence.json'))
    check('任务编号匹配', e.id === id)
    if (['T01', 'T02', 'T03', 'T08'].includes(id)) {
      const apk = readFileSync(join(dir, 'app.apk'))
      check('APK 有 ZIP 文件头和 Android 清单', apk.readUInt32LE(0) === 0x04034b50 && apk.includes('AndroidManifest.xml'))
      check('启动成功', nonempty(e.activity) && e.launchExit === 0)
    }
    if (['T01', 'T02', 'T03'].includes(id)) {
      check('构建成功', e.buildExit === 0 && /BUILD SUCCESSFUL/u.test(text('build.log')))
    }
    switch (id) {
      case 'T01':
        check('设计文档四节', ['目标', '数据模型', '页面流程', '技术选型'].every((s) => text('design.md').includes(s)))
        check('首屏包含订餐或菜单', /订餐|菜单/u.test(text('screen.xml')))
        break
      case 'T02':
        check('菜单到订单', rows(e.screens) && /菜单.*购物车.*订单/u.test(e.screens.join(' ')))
        check('固定菜单数据', rows(e.menu) && e.menu.every((item) => nonempty(item.name)))
        check('一分钟无崩溃', Number.isFinite(e.durationMs) && e.durationMs >= 60000 && file('logcat.txt') && !/FATAL EXCEPTION/u.test(text('logcat.txt')))
        break
      case 'T03':
        check('发布、列表、详情是同一条帖子', nonempty(e.postId) && rows(e.listIds) && e.listIds.includes(e.postId) && e.detailId === e.postId)
        check('详情有私聊入口', /私聊/u.test(text('detail.xml')))
        check('定位权限或明确降级', /定位|位置权限|location/iu.test(text('first-launch.xml')))
        break
      case 'T04':
        check('模拟标识与黄骅定位', /模拟|isMock/u.test(text('mock.xml')) && text('mock.xml').includes('黄骅'))
        check('关闭模拟后明确降级', /未知|定位不可用|未定位/u.test(text('normal.xml')) && e.exitCode === 0)
        break
      case 'T06':
        check('同城非空且无关键词筛选', nonempty(e.city) && e.channel === 'local' && !e.keyword && rows(e.items) && e.items.every((x) => x.city === e.city))
        check('失效登录态单独报错', nonempty(e.expiredError) && /登录|失效|过期|auth|expired/iu.test(e.expiredError))
        break
      case 'T07': {
        const labels = e.labels
        check('20 条唯一标注', labels.length === 20 && unique(labels.map((r) => r.id)) && labels.every((r) => typeof r.service === 'boolean' && Number.isFinite(r.time)))
        const gold = new Set(labels.filter((r) => r.service).map((r) => r.id))
        const hits = e.predicted.filter((v) => gold.has(v)).length
        check('precision 和 recall 均至少 0.8', unique(e.predicted) && gold.size > 0 && hits / e.predicted.length >= 0.8 && hits / gold.size >= 0.8)
        const fresh = new Set(labels.filter((r) => r.time <= e.now && e.now - r.time < 86400000).map((r) => r.id))
        check('固定时钟下仅保留 24 小时内记录', Number.isFinite(e.now) && unique(e.displayed) && e.displayed.every((x) => fresh.has(x)))
        check('通知去重且对应展示项', unique(e.notifications) && e.notifications.every((x) => e.displayed.includes(x)))
        break
      }
      case 'T08':
        check('可视登录入口', /登录/u.test(text('login.xml')))
        check('重启后会话仍有效', e.manualFileEdit === false && rows(e.afterRestart))
        check('失效时提示且无崩溃', nonempty(e.invalidNotice) && e.invalidExit === 0)
        break
      case 'T10': {
        const md = text('README.md')
        check('简介、技能、统计和项目', /^# /mu.test(md) && ['简介', '技能', '统计', '项目'].every((v) => md.includes(v)))
        check('无手机号', !/1[3-9]\d{9}/u.test(md))
        const images = [...md.matchAll(/!\[[^\]]*\]\(([^)]+)\)/gu)].map((m) => m[1])
        check('图片均有成功获取记录', rows(images) && images.every((url) => e.imageStatus?.[url] === 200))
        check('截图已人工对照', file('preview.png') && e.styleReview === 'approved')
        break
      }
      case 'T11': {
        const lab = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)
        check('记录头像采样颜色', /^#[0-9a-f]{6}$/iu.test(e.color) && file('avatar.png'))
        check('渐变解析成功', /linearGradient|linear-gradient/u.test(text('gradient.svg')) && e.parseErrors === 0)
        check('截图色差 ΔE76 ≤ 5', file('preview.png') && lab(e.sourceLab) && lab(e.renderLab) && Math.hypot(...e.sourceLab.map((v, i) => v - e.renderLab[i])) <= 5)
        check('布局边界一致', rows(e.layoutBefore) && JSON.stringify(e.layoutBefore) === JSON.stringify(e.layoutAfter))
        break
      }
      case 'T13':
        check('实习筛选与运行状态', ['实习', '日常实习'].every((s) => e.filters.includes(s)) && e.errors.length === 0 && file('screen.xml'))
        check('数量和十条排序一致', Number.isInteger(e.expectedCount) && e.expectedCount > 0 && e.count === e.expectedCount &&
          unique(e.ranked) && e.ranked.length === 10 && JSON.stringify(e.ranked) === JSON.stringify(e.expectedOrder))
        break
      case 'T14':
        check('两个独立快捷方式与启动记录', e.shortcuts.length === 2 && unique(e.shortcuts.map((x) => x.name)) &&
          e.shortcuts.every((x) => /\.lnk$/iu.test(x.name) && nonempty(x.target) && x.targetExists === true && x.pid > 0 && x.exitCode === 0))
        break
      case 'T17':
        check('正式与测试版本相同', nonempty(e.latest) && e.latest === e.beta && e.latest === e.releaseTag?.replace(/^v/u, ''))
        check('发布页、议题与讨论可访问', ['releases', 'issues', 'discussions'].every((key) =>
          validUrl(e[key]?.url) && e[key].url.includes('/' + key + '/') && e[key].status === 200))
        check('说明文档含功能和贡献说明', /功能/u.test(text('README.zh.md')) && /贡献/u.test(text('README.zh.md')))
        break
      default: throw new Error('unsupported task')
    }
  } catch { check('证据文件缺失或字段格式无效', false) }
  return result()
}
