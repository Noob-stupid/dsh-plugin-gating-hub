import { tokenize } from './catalog.js'

const DOMAIN_RULES = [
  {
    id: 'hydrology',
    label: '水文与水建模',
    family: 'geoscience-modeling',
    patterns: [/water|hydrology|river|basin|aquifer|水文|水建模|水体|流域|地下水/u],
    aliases: ['水文', '水建模', '水体', '流域', 'water model', 'hydrology'],
  },
  {
    id: 'geospatial',
    label: '空间与地理建模',
    family: 'geoscience-modeling',
    patterns: [/spatial|geospatial|gis|geographic|geometry|grid|空间|地理|网格|地形/u],
    aliases: ['空间建模', '地理', '网格', '地形', 'spatial model', 'geospatial'],
  },
  {
    id: 'earth-science',
    label: '地球科学',
    family: 'geoscience-modeling',
    patterns: [/geology|earth science|geoscience|地质|地球科学|地球/u],
    aliases: ['地质', '地球科学', 'geoscience', 'geology'],
  },
  {
    id: 'simulation',
    label: '仿真模拟',
    family: 'general',
    patterns: [/simulation|simulate|modeling|optimization|仿真|建模|优化/u],
    aliases: ['仿真', '建模', '优化', 'simulation', 'modeling'],
  },
  {
    id: 'repository',
    label: '仓库与代码',
    family: 'software-engineering',
    patterns: [/repository|repo|source code|codebase|仓库|代码|源码/u],
    aliases: ['仓库', '代码', '源码', 'repository', 'codebase'],
  },
  {
    id: 'testing',
    label: '测试与调试',
    family: 'software-engineering',
    patterns: [/test|debug|lint|build|compiler|测试|调试|构建|编译/u],
    aliases: ['测试', '调试', '构建', 'test', 'debug'],
  },
  {
    id: 'data-analysis',
    label: '数据分析',
    family: 'data-analysis',
    patterns: [/data analysis|statistics|statistical|chart|dataset|数据分析|统计|图表|数据集/u],
    aliases: ['数据分析', '统计', '图表', 'data analysis', 'statistics'],
  },
  {
    id: 'document-knowledge',
    label: '文档与知识',
    family: 'document-knowledge',
    patterns: [/document|knowledge|memory|recall|notes|文档|知识|记忆|回忆|笔记/u],
    aliases: ['文档', '知识库', '记忆', 'knowledge', 'memory'],
  },
  {
    id: 'web-research',
    label: '网页研究',
    family: 'web-research',
    patterns: [/web search|web fetch|search the web|fetch.*web|web page|browser|网页|联网搜索|搜索网页|浏览器/u],
    aliases: ['网页搜索', '联网', '网页', 'web search', 'web fetch'],
  },
  {
    id: 'hardware-simulation',
    label: '硬件与沙盒仿真',
    family: 'hardware-simulation',
    patterns: [/hardware|sandbox|assembly|sensor|红外|硬件|沙盒|装配|传感器/u],
    aliases: ['硬件', '沙盒', '装配', '传感器', 'hardware', 'sandbox'],
  },
  {
    id: 'automation-operations',
    label: '自动化与运维',
    family: 'automation-operations',
    patterns: [/deploy|install|operation|process|service|部署|安装|运维|进程|服务/u],
    aliases: ['部署', '安装', '运维', 'deploy', 'operations'],
  },
]

const FAMILY_LABELS = new Map([
  ['geoscience-modeling', '地球科学建模'],
  ['software-engineering', '软件工程'],
  ['data-analysis', '数据分析'],
  ['document-knowledge', '文档与知识'],
  ['web-research', '网页研究'],
  ['hardware-simulation', '硬件与沙盒仿真'],
  ['automation-operations', '自动化与运维'],
])

const STOP_WORDS = new Set(['tool', 'plugin', 'use', 'using', 'run', 'get', 'set', 'with', 'from', 'into', 'the', 'and', 'for', 'your', 'you', 'args', 'input', 'output', 'value', 'data', 'return', 'returns', 'produce', 'produces', 'create', 'generate', 'content', 'source', 'sources', 'current', 'information'])

// 工具名家族键：第三方插件工具按包前缀归族（mcp__openviking__ / hw_ / connection_ …）。
// 自动分组必须**同族**才算一个协作组，否则就会出现「openviking + 硬件沙盒」被凑成一组的假组合。
function familyKeyOf(name) {
  const mcp = /^(mcp__[a-z0-9]+)__/i.exec(name)
  if (mcp !== null) return mcp[1].toLowerCase()
  if (name.startsWith('hw_')) return 'hw'
  if (name.startsWith('connection_')) return 'connection'
  if (name.startsWith('plugin_console_')) return 'plugin_console'
  return 'core'
}

function featureTokens(item) {
  const raw = `${item.name.replace(/[_-]+/gu, ' ')} ${item.description} ${parameterNames(item).join(' ')}`
  return [...new Set(tokenize(raw).filter((token) => token.length > 2 && !STOP_WORDS.has(token)))]
}

function parameterNames(item) {
  return Object.keys(item.parameters?.properties ?? {})
}

function buildCapabilityCard(item) {
  const name = item.name.toLowerCase()
  const description = item.description.toLowerCase()
  const params = parameterNames(item).join(' ').toLowerCase()
  const matches = []
  for (const rule of DOMAIN_RULES) {
    let score = 0
    const evidence = []
    if (rule.patterns.some((pattern) => pattern.test(name))) {
      score += 0.4
      evidence.push('name')
    }
    if (rule.patterns.some((pattern) => pattern.test(description))) {
      score += 0.35
      evidence.push('description')
    }
    if (rule.patterns.some((pattern) => pattern.test(params))) {
      score += 0.15
      evidence.push('parameters')
    }
    if (score > 0) matches.push({ rule, score, evidence })
  }
  matches.sort((a, b) => b.score - a.score || a.rule.id.localeCompare(b.rule.id))
  const primary = matches[0]
  const domains = [...new Set(matches.map(({ rule }) => rule.id))]
  const aliases = [...new Set(matches.flatMap(({ rule }) => rule.aliases))]
  // 只把「工具名命中」的规则算进领域族：描述里出现 build/process/service 这类通用词
  // 会把完全无关的工具塞进软件工程/自动化（2026-12-02 用户指出的假组合）。
  // 名字没命中时，只有 primary 分数足够高（描述+参数都强命中）才认一个族。
  // 核心工具（无包前缀）的描述是人工维护的，描述命中可以算族；
  // 插件工具（mcp__/hw_/connection_…）只认名字命中，避免通用英文词把不同插件凑成一组。
  const strong = matches.filter(({ evidence }) => evidence.includes('name'))
  const weakAllowed = familyKeyOf(item.name) === 'core'
  const weak = matches.filter(({ score }) => score >= 0.35)
  const picked = strong.length > 0 ? strong : (weakAllowed ? weak : [])
  const families = [...new Set(picked.map(({ rule }) => rule.family).filter((value) => value !== 'general'))]
  const family = families.includes('geoscience-modeling') ? 'geoscience-modeling' : families[0] ?? 'general'
  const confidence = primary === undefined ? 0.2 : Math.min(0.98, Math.round((0.35 + primary.score + Math.min(0.15, matches.length * 0.05)) * 100) / 100)
  return {
    capabilityId: item.name,
    name: item.name,
    sourceKind: item.sourceKind,
    description: item.description,
    inputs: parameterNames(item).map((name) => ({
      name,
      type: item.parameters?.properties?.[name]?.type ?? 'unknown',
      required: Array.isArray(item.parameters?.required) && item.parameters.required.includes(name),
    })),
    outputs: /\b(return|returns|produce|produces|output|result|fetch|search|query|list|read)\b|返回|产出|输出|查询|搜索/u.test(item.description) ? ['text'] : [],
    domains,
    families,
    family,
    familyLabel: FAMILY_LABELS.get(family) ?? '未分组',
    groups: [...families],
    aliases,
    features: featureTokens(item),
    riskHints: item.riskHints,
    confidence,
    evidence: primary?.evidence ?? [],
  }
}

function buildCapabilityCatalog(catalog) {
  const out = new Map()
  for (const item of catalog instanceof Map ? catalog.values() : catalog) {
    if (item.name === 'plugin_console_tool_search' || item.name === 'plugin_console_tool_activate' || item.name === 'plugin_console_auto_plan' || item.name === 'run_code') continue
    out.set(item.name, buildCapabilityCard(item))
  }
  return out
}

function automaticClusters(capabilities) {
  const entries = [...capabilities].map((capability) => ({ capability, tokens: new Set(capability.features ?? []) })).filter(({ tokens }) => tokens.size >= 2)
  const parent = new Map(entries.map(({ capability }) => [capability.name, capability.name]))
  const find = (name) => {
    let root = parent.get(name)
    while (root !== parent.get(root)) root = parent.get(root)
    return root
  }
  const union = (a, b) => {
    const left = find(a)
    const right = find(b)
    if (left !== right) parent.set(right, left)
  }
  for (let i = 0; i < entries.length; i += 1) {
    for (let j = i + 1; j < entries.length; j += 1) {
      const a = entries[i]
      const b = entries[j]
      let intersection = 0
      for (const token of a.tokens) if (b.tokens.has(token)) intersection += 1
      const unionSize = a.tokens.size + b.tokens.size - intersection
      const similarity = unionSize === 0 ? 0 : intersection / unionSize
      if (intersection >= 2 && similarity >= 0.34) union(a.capability.name, b.capability.name)
    }
  }
  const clustersMap = new Map()
  for (const { capability } of entries) {
    const root = find(capability.name)
    const list = clustersMap.get(root) ?? []
    list.push(capability)
    clustersMap.set(root, list)
  }
  const clusters = [...clustersMap.values()].filter((members) => members.length >= 2 && members.length <= 12)
  return clusters.map((members) => {
    let total = 0
    let pairs = 0
    for (let i = 0; i < members.length; i += 1) {
      for (let j = i + 1; j < members.length; j += 1) {
        const a = new Set(members[i].features ?? [])
        const b = new Set(members[j].features ?? [])
        let intersection = 0
        for (const token of a) if (b.has(token)) intersection += 1
        const unionSize = a.size + b.size - intersection
        total += unionSize === 0 ? 0 : intersection / unionSize
        pairs += 1
      }
    }
    return { members, cohesion: pairs === 0 ? 0 : total / pairs }
  })
}

function buildCapabilityGroups(capabilities, { minConfidence = 0.65, maxGroupTools = 12, customGroups = [] } = {}) {
  const capabilityList = capabilities instanceof Map ? [...capabilities.values()] : [...capabilities]
  const grouped = new Map()
  for (const capability of capabilityList) {
    if (capability.confidence < minConfidence) continue
    for (const family of capability.families?.length ? capability.families : []) {
      const list = grouped.get(family) ?? []
      list.push(capability)
      grouped.set(family, list)
    }
  }
  const groups = []
  for (const [family, members] of grouped) {
    // 同一领域里再按包家族拆开：openviking 的工具不会和 hw_* 混成一组。
    const byFamily = new Map()
    for (const member of members) {
      const key = familyKeyOf(member.name)
      const list = byFamily.get(key) ?? []
      list.push(member)
      byFamily.set(key, list)
    }
    for (const [key, bucket] of byFamily) {
      bucket.sort((a, b) => b.confidence - a.confidence || a.name.localeCompare(b.name))
      if (bucket.length < 2) continue
      groups.push({
        id: key === 'core' ? family : `${family}::${key}`,
        label: (FAMILY_LABELS.get(family) ?? family) + (key === 'core' ? '' : ` · ${key}`),
        kind: 'taxonomy',
        confidence: Math.round(bucket.reduce((sum, item) => sum + item.confidence, 0) / bucket.length * 100) / 100,
        members: bucket.slice(0, 50).map((item) => ({
          name: item.name,
          domains: item.domains,
          aliases: item.aliases,
          features: item.features,
          confidence: item.confidence,
        })),
      })
    }
  }
  for (const { members, cohesion } of automaticClusters(capabilityList)) {
    if (cohesion < 0.34) continue
    const groupConfidence = Math.min(0.9, Math.round((0.55 + cohesion * 0.35) * 100) / 100)
    if (groupConfidence < minConfidence) continue
    const sharedFamily = members[0].families?.find((family) => members.every((item) => item.families?.includes(family)))
    if (sharedFamily !== undefined) continue
    // 纯度闸门：自动聚类只允许同一个包家族内部成组（不同插件的工具不凑一起）。
    const familyKeys = new Set(members.map((item) => familyKeyOf(item.name)))
    if (familyKeys.size !== 1) continue
    const tokenCounts = new Map()
    for (const member of members) {
      for (const token of member.features ?? []) tokenCounts.set(token, (tokenCounts.get(token) ?? 0) + 1)
    }
    const labelToken = [...tokenCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? 'capability'
    const familyKey = [...familyKeys][0]
    const id = `auto:${familyKey}:${labelToken.replace(/[^a-z0-9_-]+/gi, '-').slice(0, 40)}`
    const sorted = [...members].sort((a, b) => b.confidence - a.confidence || a.name.localeCompare(b.name))
    for (const member of sorted) {
      member.groups = [...new Set([...(member.groups ?? []), id])]
      member.confidence = Math.max(member.confidence, groupConfidence)
      member.evidence = [...new Set([...(member.evidence ?? []), 'auto-cluster'])]
    }
    groups.push({
      id,
      label: `自动协作：${familyKey === 'core' ? labelToken : familyKey}`,
      kind: 'auto',
      confidence: groupConfidence,
      members: sorted.slice(0, 50).map((item) => ({
        name: item.name,
        domains: item.domains,
        aliases: item.aliases,
        features: item.features,
        confidence: item.confidence,
      })),
    })
  }
  // 用户自定义协作组：显式声明优先于自动推断（同名 id 覆盖自动组）。
  const seen = new Set(groups.map((group) => group.id))
  for (const custom of Array.isArray(customGroups) ? customGroups : []) {
    const id = typeof custom?.id === 'string' ? custom.id.trim() : ''
    if (id === '' || seen.has(id)) continue
    const names = Array.isArray(custom?.members) ? custom.members.filter((name) => typeof name === 'string' && capabilityList.some((item) => item.name === name)) : []
    if (names.length === 0) continue
    seen.add(id)
    groups.push({
      id,
      label: typeof custom?.label === 'string' && custom.label.trim() !== '' ? custom.label.trim() : `自定义：${id}`,
      kind: 'custom',
      // 来源只给面板展示用：采纳自反思建议 / 手动导入 / 旧配置里没有来源的自定义组。
      ...(custom.origin === 'proposal' || custom.origin === 'import' ? { origin: custom.origin } : {}),
      ...(typeof custom.evidence === 'string' && custom.evidence.trim() !== '' ? { evidence: custom.evidence.trim() } : {}),
      confidence: 1,
      members: names.slice(0, 50).map((name) => {
        const item = capabilityList.find((capability) => capability.name === name)
        return { name, domains: item?.domains ?? [], aliases: item?.aliases ?? [], features: item?.features ?? [], confidence: item?.confidence ?? 1 }
      }),
    })
  }
  groups.sort((a, b) => b.confidence - a.confidence || a.id.localeCompare(b.id))
  return groups
}

function scoreCapability(capability, taskTokens) {
  if (capability === null || typeof capability !== 'object' || !Array.isArray(taskTokens) || taskTokens.length === 0) return 0
  const name = typeof capability.name === 'string' ? capability.name.toLowerCase() : ''
  const description = typeof capability.description === 'string' ? capability.description.toLowerCase() : ''
  // 旧数据 / 第三方组的 aliases/domains/features 可能混入非字符串元素或非数组值：逐个过滤后再拼接与计分。
  const aliases = Array.isArray(capability.aliases) ? capability.aliases.filter((alias) => typeof alias === 'string') : []
  const domains = Array.isArray(capability.domains) ? capability.domains.filter((domain) => typeof domain === 'string') : []
  const features = Array.isArray(capability.features) ? capability.features.filter((feature) => typeof feature === 'string') : []
  const searchable = [name, description, ...aliases, ...domains, ...features].join(' ').toLowerCase()
  let score = 0
  for (const token of taskTokens) {
    if (name === token) score += 12
    else if (name.includes(token)) score += 6
    if (description.includes(token)) score += 4
    if (aliases.some((alias) => alias.toLowerCase().includes(token))) score += 5
    if (domains.some((domain) => domain.includes(token))) score += 3
  }
  const confidence = Number.isFinite(capability.confidence) ? capability.confidence : 0
  if (taskTokens.some((token) => searchable.includes(token))) score += confidence * 2
  return Math.round(score * 100) / 100
}

function memberMatchText(member) {
  if (member === null || typeof member !== 'object') return []
  return [
    typeof member.name === 'string' ? member.name : '',
    ...(Array.isArray(member.aliases) ? member.aliases : []),
    ...(Array.isArray(member.domains) ? member.domains : []),
    ...(Array.isArray(member.features) ? member.features : []),
  ].filter((value) => typeof value === 'string' && value !== '')
}

function matchCapabilityGroups(taskText, groups, limit = 5) {
  const tokens = tokenize(taskText)
  if (tokens.length === 0) return []
  const scored = (Array.isArray(groups) ? groups : []).map((group) => {
    // issue #37：members 可能来自 observed 组或旧数据，aliases/domains/features 未必齐全；
    // 展平前逐个净化，缺字段按空数组处理，绝不让整轮曝光失败。
    const members = Array.isArray(group?.members) ? group.members : []
    const haystack = [
      typeof group?.id === 'string' ? group.id : '',
      typeof group?.label === 'string' ? group.label : '',
      ...members.flatMap(memberMatchText),
    ].join(' ').toLowerCase()
    let score = 0
    for (const token of tokens) if (haystack.includes(token)) score += token === group?.id ? 10 : 4
    const confidence = Number.isFinite(group?.confidence) ? group.confidence : 0
    return { group, score: score + (score > 0 ? confidence : 0) }
  }).filter(({ score }) => score >= 8)
  scored.sort((a, b) => b.score - a.score || String(a.group?.id ?? '').localeCompare(String(b.group?.id ?? '')))
  return scored.slice(0, limit).map(({ group, score }) => ({ ...group, score: Math.round(score * 100) / 100 }))
}

function selectGroupCapabilities(taskText, capabilities, groups, { maxGroupTools = 6 } = {}) {
  const tokens = tokenize(taskText)
  const matchedGroups = matchCapabilityGroups(taskText, groups)
  const names = new Set()
  const selections = []
  for (const group of matchedGroups) {
    const ranked = (Array.isArray(group.members) ? group.members : []).map((member) => {
      const name = typeof member?.name === 'string' ? member.name : ''
      const capability = capabilities instanceof Map ? capabilities.get(name) : capabilities.find((item) => item.name === name)
      return { capability, score: capability === undefined ? 0 : scoreCapability(capability, tokens) }
    }).filter(({ score }) => score > 0).sort((a, b) => b.score - a.score || a.capability.name.localeCompare(b.capability.name))
    for (const { capability, score } of ranked.slice(0, maxGroupTools)) {
      if (names.has(capability.name)) continue
      names.add(capability.name)
      selections.push({ name: capability.name, family: group.id, score })
    }
  }
  selections.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
  return { names: selections.map((item) => item.name), selections, groups: matchedGroups }
}

export { buildCapabilityCatalog, buildCapabilityCard, buildCapabilityGroups, matchCapabilityGroups, scoreCapability, selectGroupCapabilities }
