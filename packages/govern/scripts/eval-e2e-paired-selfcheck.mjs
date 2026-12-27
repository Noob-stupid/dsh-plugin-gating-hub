// 离线 Grader 自检与负控：黄金调用序列应 20/20 通过，空工作区与伪造 result.json 应 20/20 被拒绝。
// 同时核对首轮 selectActiveTools 对参考工具集的覆盖率与检索 Top10 覆盖率，不发起任何模型请求。
import { mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ALL_SCHEMAS, DOMAIN_SCHEMAS, CORE_TOOLS } from './eval-e2e-paired-schemas.mjs'
import { createBaseState, executeDomainTool, executeCoreTool } from './eval-e2e-paired-tools.mjs'
import { TASKS, applyGolden } from './eval-e2e-paired-tasks.mjs'
import { catalog, searchCatalog, runSelectActiveTools, currentCodeSha } from './eval-e2e-paired-gov.mjs'

export function runSelfcheck(outDir) {
  const selfRoot = join(outDir, 'selfcheck')
  rmSync(selfRoot, { recursive: true, force: true })
  mkdirSync(selfRoot, { recursive: true })
  const results = []
  for (const task of TASKS) {
    const mk = (kind) => {
      const d = join(selfRoot, task.id, kind)
      mkdirSync(d, { recursive: true })
      writeFileSync(join(d, 'state.json'), JSON.stringify(createBaseState(), null, 2))
      return d
    }
    const goldenDir = mk('golden')
    applyGolden(goldenDir, task, executeDomainTool, executeCoreTool)
    const goldenGrade = task.grade(goldenDir)
    const emptyGrade = task.grade(mk('empty'))
    const wrongDir = mk('wrong')
    executeCoreTool(wrongDir, 'write', { path: 'result.json', content: JSON.stringify(task.wrongResult(), null, 2) })
    const wrongGrade = task.grade(wrongDir)
    const initialVisible = runSelectActiveTools(task.prompt, [])
    const missingInitial = task.expected.filter((n) => !initialVisible.includes(n))
    const searchTop10 = searchCatalog(catalog, task.prompt, 10).items.map((i) => i.name)
    results.push({
      id: task.id, domain: task.domain,
      goldenOk: goldenGrade.ok,
      failedGoldenChecks: goldenGrade.checks.filter((c) => !c.pass).map((c) => c.name),
      emptyRejected: !emptyGrade.ok,
      wrongRejected: !wrongGrade.ok,
      initialVisibleCount: initialVisible.length, missingInitial,
      searchPromptCoversExpected: task.expected.every((e) => searchTop10.includes(e)),
    })
  }
  const summary = {
    ok: false,
    toolCount: ALL_SCHEMAS.length, domainToolCount: DOMAIN_SCHEMAS.length, coreProtected: CORE_TOOLS,
    tasks: TASKS.length,
    goldenPassed: results.filter((r) => r.goldenOk).length,
    emptyRejected: results.filter((r) => r.emptyRejected).length,
    wrongRejected: results.filter((r) => r.wrongRejected).length,
    initialAllExpectedCovered: results.filter((r) => r.missingInitial.length === 0).length,
    avgInitialVisibleTools: Number((results.reduce((a, r) => a + r.initialVisibleCount, 0) / results.length).toFixed(2)),
    searchTop10CoversExpected: results.filter((r) => r.searchPromptCoversExpected).length,
    sha: currentCodeSha(),
  }
  summary.ok = summary.goldenPassed === summary.tasks && summary.emptyRejected === summary.tasks && summary.wrongRejected === summary.tasks
  writeFileSync(join(outDir, 'selfcheck.json'), JSON.stringify({ ...summary, taskDetails: results }, null, 2), 'utf8')
  return summary
}
