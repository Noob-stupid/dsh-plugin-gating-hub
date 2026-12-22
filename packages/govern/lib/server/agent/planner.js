import { createHash } from 'node:crypto'
import { selectGroupCapabilities } from './capability.js'

const TASK_TEMPLATES = [
  {
    id: 'research_brief',
    description: 'Run a read-only multi-source research brief without writing a document',
    pattern: /快速调研|只读研究|研究简报|research brief|read-only research/iu,
    minGroups: 1,
    requiresSink: false,
  },
  {
    id: 'research_to_doc',
    description: 'Collect information from one or more capability groups and write a document',
    pattern: /调研|研究|报告|文档|资料|整理|汇总|research|report|document/iu,
    minGroups: 1,
  },
  {
    id: 'multi_source_compare',
    description: 'Compare information from at least two capability groups and write a document',
    pattern: /比较|对比|异同|compare|comparison/iu,
    minGroups: 2,
  },
]

function findDocumentSink(capabilities, hidden) {
  const candidates = [...capabilities.values()].filter((capability) => {
    if (hidden.has(capability.name)) return false
    const inputs = new Set(capability.inputs.map((input) => input.name))
    return capability.name === 'write' || (inputs.has('content') && ['file_path', 'path', 'uri'].some((key) => inputs.has(key)))
  })
  candidates.sort((a, b) => (a.name === 'write' ? -1 : b.name === 'write' ? 1 : a.name.localeCompare(b.name)))
  return candidates[0] ?? null
}

function stableName(templateId, taskText, capabilityNames) {
  const hash = createHash('sha256').update(`${templateId}\n${taskText}\n${[...capabilityNames].sort().join(',')}`).digest('hex').slice(0, 10)
  return `plugin_console_auto_${templateId}_${hash}`
}

function argumentsForCapability(capability, taskText) {
  const args = {}
  for (const input of capability.inputs ?? []) {
    if (input.required !== true) continue
    if (input.name === 'queries') args.queries = [taskText]
    else if (['query', 'prompt', 'task', 'text', 'content', 'keyword', 'search'].includes(input.name)) args[input.name] = taskText
    else throw new Error(`required input "${input.name}" cannot be inferred safely`)
  }
  return args
}

function buildComposite({ template, taskText, selections, sink }) {
  const sources = selections.filter((selection) => sink === null || selection.name !== sink.name)
  const name = stableName(template.id, taskText, [...sources.map((item) => item.name), ...(sink === null ? [] : [sink.name])])
  const steps = sources.map((selection, index) => ({
    id: `source_${index + 1}`,
    capability: selection.capability ?? selection.name,
    tool: selection.name,
    args: selection.arguments ?? {},
    requires: [],
    produces: { text: 'text' },
  }))
  if (sink !== null) {
    const pathKey = sink.inputs.some((input) => input.name === 'file_path') ? 'file_path' : sink.inputs.some((input) => input.name === 'path') ? 'path' : 'uri'
    const content = sources.map((selection, index) => `## ${selection.name}\n\${steps.source_${index + 1}.text}`).join('\n\n')
    steps.push({
      id: 'write_document',
      capability: 'document.write',
      tool: sink.name,
      args: { [pathKey]: '${outputPath}', content },
      requires: sources.map((_selection, index) => `source_${index + 1}`),
      produces: {},
    })
  }
  return {
    name,
    description: `Auto-planned ${template.id}: ${taskText.replace(/\s+/gu, ' ').trim().slice(0, 160)}`,
    mode: 'dag',
    maxParallel: Math.min(4, Math.max(1, sources.length)),
    inputs: sink === null ? {} : { outputPath: { type: 'string', description: 'Output document path', required: true } },
    steps,
    requiresConfirmation: sink !== null,
  }
}

function planTask({ taskText, capabilities, capabilityGroups, hiddenTools = [], excludeTools = [], templates = TASK_TEMPLATES, maxGroupTools = 4, readOnly = false }) {
  const text = String(taskText ?? '').trim()
  if (text === '') return { ok: false, issues: ['Task text is required.'], warnings: [], composite: null }
  const hidden = new Set([...hiddenTools, ...excludeTools])
  const matchedTemplates = templates.filter((template) => template.pattern.test(text))
  const attempts = []
  for (const template of matchedTemplates) {
    const grouped = selectGroupCapabilities(text, capabilities, capabilityGroups, { maxGroupTools: readOnly ? 20 : maxGroupTools })
    const selections = []
    const issues = []
    const warnings = []
    if (grouped.groups.some((group) => group.kind === 'auto')) warnings.push('Plan uses an automatically discovered capability group.')
    for (const selection of grouped.selections) {
      if (hidden.has(selection.name)) continue
      const capability = capabilities instanceof Map ? capabilities.get(selection.name) : capabilities.find((item) => item.name === selection.name)
      if (capability === undefined) continue
      if (readOnly && ((capability.riskHints ?? ['unknown']).includes('write') || (capability.riskHints ?? ['unknown']).includes('unknown'))) {
        warnings.push(`${selection.name} was skipped: read-only mode requires a known read-only capability`)
        continue
      }
      try {
        selections.push({ ...selection, capability: capability.name, arguments: argumentsForCapability(capability, text) })
      } catch (error) {
        warnings.push(`${selection.name} was skipped: ${error.message}`)
      }
    }
    const families = new Set(selections.map((selection) => selection.family))
    if (families.size < template.minGroups) issues.push(`Template "${template.id}" requires ${template.minGroups} matching capability group(s).`)
    const sink = template.requiresSink === false ? null : findDocumentSink(capabilities, hidden)
    if (template.requiresSink !== false && sink === null) issues.push('No visible document sink with content and file_path/path inputs is available.')
    const sources = selections.filter((selection) => sink === null || selection.name !== sink.name)
    if (sources.length === 0) issues.push('No source capability matched the task.')
    if (sink !== null) {
      const sinkInputs = new Set(sink.inputs.map((input) => input.name))
      if (!sinkInputs.has('content')) issues.push(`Document sink "${sink.name}" does not accept content.`)
      if (!sinkInputs.has('file_path') && !sinkInputs.has('path') && !sinkInputs.has('uri')) issues.push(`Document sink "${sink.name}" does not accept a file path.`)
    }
    for (const selection of sources) {
      const capability = capabilities instanceof Map ? capabilities.get(selection.name) : capabilities.find((item) => item.name === selection.name)
      if (capability === undefined) {
        issues.push(`Capability "${selection.name}" is unavailable.`)
      } else if ((capability.outputs ?? []).length > 0 && !capability.outputs.includes('text')) {
        issues.push(`Capability "${selection.name}" does not declare a text artifact.`)
      } else if ((capability.outputs ?? []).length === 0) {
        warnings.push(`Capability "${selection.name}" has unknown output type; the template will request text.`)
      }
    }
    const attempt = { template, grouped, selections, sink, sources, issues, warnings }
    attempts.push(attempt)
    if (issues.length === 0) {
      const composite = buildComposite({ template, taskText: text, selections: sources, sink })
      const requiredActiveTools = [...new Set([...sources.map((item) => item.name), ...(sink === null ? [] : [sink.name]), composite.name])]
      return {
        ok: true,
        templateId: template.id,
        taskText: text,
        groups: grouped.groups,
        capabilities: requiredActiveTools,
        requiredActiveTools: requiredActiveTools.length,
        compatibility: { ok: true, issues: [], warnings },
        composite,
      }
    }
  }
  const first = attempts[0]
  return {
    ok: false,
    templateId: first?.template.id ?? null,
    taskText: text,
    groups: first?.grouped.groups ?? [],
    capabilities: first?.selections.map((item) => item.name) ?? [],
    requiredActiveTools: 0,
    compatibility: { ok: false, issues: first?.issues ?? ['No task template matched.'], warnings: first?.warnings ?? [] },
    composite: null,
  }
}

function previewRuntimePlan(runtime, taskText, options = {}) {
  if (runtime === null || runtime.status !== 'running') return { ok: false, issues: ['Tool governance runtime is not active.'], warnings: [], composite: null }
  return planTask({
    taskText,
    capabilities: runtime.capabilities,
    capabilityGroups: runtime.capabilityGroups,
    hiddenTools: runtime.config.hiddenTools,
    excludeTools: options.excludeTools ?? [],
    readOnly: options.readOnly === true,
    maxGroupTools: runtime.config.capabilitySemantics?.maxGroupTools ?? 6,
  })
}

function planConfigPatch(current, plan) {
  return {
    composites: [...(current.composites ?? []).filter((item) => item.name !== plan.composite.name), plan.composite],
    pinnedTools: [...new Set([...(current.pinnedTools ?? []), plan.composite.name])],
    maxActiveTools: Math.max(current.maxActiveTools, plan.requiredActiveTools + 4),
  }
}

export { TASK_TEMPLATES, planConfigPatch, planTask, previewRuntimePlan }
