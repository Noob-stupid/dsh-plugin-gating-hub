window.__ModuleLoader__.load({
	id: "@noob-stupid/dsh-plugin-tool-govern",
	factory(require) {
		const react = require("react");
		const el = react.createElement;
		const NS = "settings.pluginConsole.toolGovern";
		const zh = {
			toolGovernNavOverview: "概览",
			toolGovernNavTools: "可见工具",
			toolGovernNavGroups: "协作组与反思",
			toolGovernNavPlanning: "自动规划",
			toolGovernNavAdvanced: "高级设置",
			toolGovernNavInspect: "查看会话工具",
			toolGovernNavMain: "当前会话",
			toolGovernNavChild: "子任务",
			toolGovernNavReadOnly: "只读查看，主会话保持不变。",
			toolGovernNavScope: "作用域工具",
			toolGovernNavNoProposals: "暂无反思建议。工具多次配合使用后，建议会显示在这里。",
			toolGovernNavRefresh: "刷新列表",
			toolGovernNavNoTools: "当前会话暂无可见工具。",
			toolGovernNavProposals: "建议数",
			toolGovernLabel: "[tool govern]",
			toolGovernTitle: "工具治理：按任务动态暴露工具，减少 Schema 膨胀",
			toolGovernRunning: "运行中",
			toolGovernWaiting: "等待宿主工具服务",
			toolGovernDisabled: "已停用",
			toolGovernUnsupported: "当前宿主不支持",
			toolGovernConflict: "工具名冲突：{names}",
			toolGovernError: "错误：{error}",
			toolGovernCatalog: "工具总数",
			toolGovernActive: "当前活跃",
			toolGovernSchemaBytes: "最近 Schema",
			toolGovernFailed: "失败调用",
			toolGovernMaxActive: "最大活跃工具数",
			toolGovernBypassed: "工具数 {n} 低于阈值 {min}，已跳过限制（工具很少时无需额外搜索/激活往返）",
			toolGovernEvalTitle: "Golden task 评测（M3）",
			toolGovernEvalRun: "运行评测",
			toolGovernEvalEmpty: "还没有评测记录",
			toolGovernEvalSummary: "任务 {count} · recall {recall} · precision {precision} · 平均活跃 {active} · Schema {bytes}B（-{reduction}%）",
			toolGovernEvalNote: "这是检索层评测，不调用模型；模型端到端成功率仍需真实会话 A/B。",
			toolGovernHidden: "隐藏工具（每行一个）",
			toolGovernPinned: "固定工具（每行一个）",
			toolGovernOptimize: "压缩工具描述中的多余空白",
			toolGovernSave: "保存设置",
			toolGovernSaved: "工具治理设置已保存",
			toolGovernToggleOn: "已开启工具治理",
			toolGovernToggleOff: "已停用工具治理",
			toolGovernSwitchOn: "工具治理已开启",
			toolGovernSwitchOff: "工具治理已关闭",
			toolGovernSwitchEnable: "开启治理",
			toolGovernSwitchDisable: "停用治理",
			toolGovernSwitchHint: "停用后释放限制并恢复宿主原始工具视图；再次开启会重新应用策略。",
			toolGovernEnableLabel: "启用工具治理",
			toolGovernModeCompat: "兼容模式：只做调用治理",
			toolGovernModeFull: "完整",
			toolGovernCompatHint: "兼容模式：这个会话是治理开启前的旧会话，只对调用做治理；点一次「升级本会话」后永久生效，新会话默认就是完整治理。",
			toolGovernLegacyHint: "兼容模式：只对调用做治理；搜索/激活需新会话。",
			toolGovernLoading: "正在读取工具治理状态…",
			toolGovernLoadFailed: "读取工具治理状态失败",
			toolGovernSchemaTitle: "Schema 优化工作室",
			toolGovernSchemaSummary: "{tools} 个工具 · {withIssues} 个有问题 · {high} 个高优先级 · {bytes} 字节",
			toolGovernSchemaIssues: "问题",
			toolGovernSchemaApply: "应用描述",
			toolGovernSchemaApplied: "描述已应用，下一步模型请求生效",
			toolGovernSchemaEmpty: "当前没有 Schema 问题。",
			toolGovernCompositeTitle: "组合工具",
			toolGovernCompositeDesc: "声明式 JSON：name 使用 plugin_console_ 前缀，steps 中的 tool 会走原生执行流水线。mode 设为 dag 后，可用 id/requires 声明依赖、produces 声明 artifact，并通过 ${steps.<id>.<artifact>} 交接。",
			toolGovernCapabilityTitle: "能力协作组",
			toolGovernCapabilityDesc: "根据工具描述、参数和领域词自动识别同系列能力；分组只用于任务匹配，不会把整组工具全部暴露。",
			toolGovernCapabilityEmpty: "暂无可自动识别的协作组。",
			toolGovernCapabilityConfidence: "置信度 {value}%",
			toolGovernCapabilityAutoGroup: "自动识别同系列能力",
			toolGovernCapabilitySmartSelection: "按任务智能选择能力",
			toolGovernCapabilitySticky: "工具集稳定模式（长会话推荐）",
			toolGovernStickyHint: "开启后只在首次任务 / 显式激活 / 点「重新选择工具」时改动可见工具集；任务措辞与工具结果不再触发重算，避免每步让 prompt cache 整段失效。",
			toolGovernReselect: "重新选择工具",
			toolGovernReselectDone: "已按当前任务重新选择工具",
			toolGovernReselectFailed: "重新选择失败：{error}",
			toolGovernExposureWarning: "本会话可见工具集已变化 {n} 次；长会话下可能让 prompt cache 失效。稳定模式默认开启；需要跟随新任务时点「重新选择工具」。",
			toolGovernGroupProposalsTitle: "反思建议（采纳后才生效）",
			toolGovernGroupAdopt: "采纳",
			toolGovernGroupAdoptAll: "全部采纳（{n} 条）",
			toolGovernGroupAdoptAllDone: "已采纳 {n} 条反思建议（失败 {failed} 条）",
			toolGovernGroupAdoptFailed: "采纳失败：{error}",
			toolGovernGroupAdopted: "已采纳：{label}",
			toolGovernGroupRename: "改名",
			toolGovernMembers: "编辑成员",
			toolGovernFilter: "搜索工具名称或说明",
			toolGovernCancel: "取消",
			toolGovernMemberSave: "保存成员",
			toolGovernSamples: "最近 500 条事件中的成员调用（失败 / 调用） · 采纳前 {before} · 采纳后 {after}",
			toolGovernFilterGroup: "查找协作组或工具",
			toolGovernGroupDelete: "删除",
			toolGovernGroupDeleted: "已删除分组：{label}",
			toolGovernGroupDeleteConfirm: "删除自定义组「{label}」？只删分组，不会卸载插件。",
			toolGovernGroupGoMarket: "去市场",
			toolGovernGroupFailed: "操作失败：{error}",
			toolGovernMaxShared: "共享池上限",
			toolGovernSharedDecay: "共享池回收天数（未使用）",
			toolGovernSharedPool: "共享池（常驻、不占名额）",
			toolGovernSharedCandidates: "观察区（候选，未入池）",
			toolGovernSharedPoolEmpty: "共享池为空（跨会话复用或手动配置后出现）",
			toolGovernGroupImportTitle: "导入自定义协作组",
			toolGovernGroupImportHint: "粘贴 JSON：{ \"id\": \"my-flow\", \"label\": \"我的流程\", \"members\": [\"hw_get_assembly\", \"web_search\"] }。缺失的成员会列出所属包名，去「功能包 → 插件市场」搜索安装即可。",
			toolGovernGroupImportBtn: "导入协作组",
			toolGovernGroupImportDone: "已导入协作组：{label}",
			toolGovernGroupImportMissing: "缺失 {n} 个：{list}（到插件市场搜索安装）",
			toolGovernGroupImportInvalid: "JSON 无效：{error}",
			toolGovernGroupExport: "分享 / 导出 JSON",
			toolGovernGroupExportDone: "已导出：{members} 个成员 · {plugins} 个可映射包",
			toolGovernGroupExportCopied: "；已复制到剪贴板",
			toolGovernGroupExportManual: "；剪贴板不可用，请复制下方 JSON",
			toolGovernGroupMemberCount: "{total} 个成员 · 当前可用 {available} 个",
			toolGovernMemberUnavailable: "当前不可用",
			toolGovernInternalTool: "治理内部工具",
			toolGovernGroupRecheck: "补齐协作组成员",
			toolGovernGroupRecheckDone: "已补齐 {added} 个成员，仍缺失 {missing} 个",
			toolGovernGroupMissingHint: "以下原始成员当前未出现在协作能力中，可去市场安装后点「补齐协作组成员」：",
			toolGovernGroupInstallBtn: "一键安装缺失插件（需确认）",
			toolGovernGroupInstallConfirm: "确认安装插件包 {pkg} 吗？安装由宿主后台任务执行，不会自动安装其他包。",
			toolGovernGroupInstallCancelled: "已取消安装，未执行任何操作。",
			toolGovernGroupInstallRunning: "正在安装 {pkg}…",
			toolGovernGroupInstallDone: "安装完成：{pkg}。请刷新面板，或点击「补齐协作组成员」同步缺失成员。",
			toolGovernGroupInstallFailed: "安装失败（{pkg}）：{error}",
			toolGovernMarketFallback: "无法自动跳转市场，请在插件市场搜索：{query}",
			toolGovernGroupInstallInvalid: "缺少合法的 npm 包名，无法一键安装；请使用「去市场」搜索。",
			toolGovernPlanningMode: "自动规划执行模式",
			toolGovernPlanningSuggest: "仅预览规划（默认）",
			toolGovernPlanningAutoRead: "自动执行只读规划",
			toolGovernPlanningAutoSafe: "自动执行安全规划（写操作交宿主把关；完全权限直接执行）",
			toolGovernRolloutPercent: "能力语义灰度比例（%）",
			toolGovernAutoRollback: "失败率超阈值时自动回滚",
			toolGovernRollbackActive: "能力语义与自动执行已自动回滚。",
			toolGovernPlanTitle: "任务规划",
			toolGovernPlanDesc: "输入任务，按能力组和任务模板生成可预览的协作 DAG；应用前会检查依赖、artifact 和文档输出兼容性。",
			toolGovernPlanPreview: "生成预览",
			toolGovernPlanApply: "应用规划",
			toolGovernPlanReady: "规划已生成，可预览后应用。",
			toolGovernPlanFailed: "无法生成规划，请检查能力组与兼容性提示。",
			toolGovernPlanGroups: "协作组",
			toolGovernPlanCapabilities: "能力",
			toolGovernCompositeSave: "保存组合工具",
			toolGovernCompositeSaved: "组合工具已保存",
			toolGovernCompositeInvalid: "组合工具 JSON 无效",
			toolGovernCompositeEdit: "编辑 JSON",
			toolGovernCompositeHide: "收起 JSON",
			toolGovernCapWarning: "部分工具由宿主直接提供，实际可见数量可能超过设置的上限。",
			toolGovernCodeModeOverrideWarning: "Code Mode 的原生 SDK 描述不支持覆盖；当前描述覆盖只在原生工具模式下生效。",
			toolGovernHeading: "工具与协作",
			toolGovernHeadingSub: "按当前任务筛选插件工具。主机核心工具始终保留。",
			toolGovernGraph: "关联视图",
			toolGovernGraphHint: "左侧是协作组，右侧是工具来源。点击任一项筛选。连线表示组内成员关系。",
			toolGovernList: "分组列表",
			toolGovernNoMatches: "没有匹配的协作组",
			toolGovernAll: "全部",
			toolGovernLocal: "本地工具",
			toolGovernExample: "试用示例",
			toolGovernSessionTag: "会话 {id}",
			toolGovernPermTitle: "宿主权限",
			toolGovernPermReadOnly: "只读",
			toolGovernPermWorkspace: "工作区写入",
			toolGovernPermFull: "完全权限",
			toolGovernPermUnknown: "未知",
			toolGovernApprovalNever: "审批：从不",
			toolGovernApprovalAsk: "审批：询问",
			toolGovernPermHint: "按本会话单独解析（沙箱 + 审批）",
			toolGovernStatusHelp: "关掉后 Agent 会看到宿主提供的全部原始工具，不再按任务做筛选、分组与数量控制。",
			toolGovernDisabledHint: "已停用：Agent 现在看到的是宿主原始的全部工具。",
			toolGovernStatActive: "本次给模型的工具",
			toolGovernStatActiveHint: "全局工具目录 {catalog} 个",
			toolGovernStatSchema: "当前工具参数体积",
			toolGovernStatSchemaHint: "等待会话工具数据",
			toolGovernStatReduction: "全量估算 {bytes} B · 节省 {pct}%",
			toolGovernStatFailed: "近期失败调用（全局）",
			toolGovernStatFailedHint: "共 {total} 次调用",
			toolGovernTryTitle: "预览任务步骤",
			toolGovernTryDesc: "用一句话描述任务，系统会自动挑出能配合的插件能力并排好执行顺序。这里只预览，不会真的执行。",
			toolGovernActiveTitle: "当前会话的可见工具",
			toolGovernCompatUpgrade: "升级本会话",
			toolGovernLearnedAliases: "从使用中自动学习：{n} 个词条（实时生效，无需确认）",
			toolGovernSemanticBridge: "本地语义桥：127.0.0.1:{port} · {status}（占位，等本地小模型接入）",
			toolGovernSemanticRunning: "运行中",
			toolGovernSemanticStarting: "启动中",
			toolGovernSemanticError: "端口/启动失败",
			toolGovernSemanticOff: "本地语义桥：未启用",
			toolGovernCompatUpgraded: "已升级：本会话现在使用完整治理，下一步生效。",
			toolGovernGroupCore: "核心工具",
			toolGovernGroupGovernance: "治理工具",
			toolGovernGroupMcp: "MCP 工具",
			toolGovernGroupPlugin: "第三方工具",
			toolGovernGroupMore: "还有 {n} 个",
			toolGovernGroupLess: "收起",
			toolGovernTodosOpen: "{active} 进行中 · {pending} 待办",
			toolGovernTodosDone: "已完成 {n}",
			toolGovernTodosShowDone: "显示已完成",
			toolGovernTodosHideDone: "收起已完成",
			toolGovernActiveCopy: "复制名单",
			toolGovernActiveCopied: "已复制",
			toolGovernActiveCompare: "对比上次",
			toolGovernActiveNoPrev: "已保存本次快照；下次再点可对比。",
			toolGovernActiveDiff: "相比上次：+{added} / -{removed}",
			toolGovernTodoPlan: "选工具",
			toolGovernTodosWrite: "写进任务清单",
			toolGovernTodosConfirmBtn: "确认覆盖并写入",
			toolGovernTodosConfirm: "当前还有 {n} 条未完成任务，再点一次会覆盖它们。",
			toolGovernTodosWritten: "已写入 {n} 条任务（对话里的待办面板会同步）。",
			toolGovernTodosNoSession: "没有选中会话，无法写入任务清单。",
			toolGovernTodosEmpty: "这份计划没有可写入的步骤。",
			toolGovernActiveHint: "按任务收窄后的可见面；read/write/bash 等 host 工具与治理工具始终保留。",
			toolGovernTodosTitle: "当前会话的任务清单",
			toolGovernTodosUse: "用清单当任务",
			toolGovernTodosHint: "来自 todo_write（与对话里的待办面板同一份）；只读，不会替你改清单。",
			// 计划→任务清单的人话动作词（planStepText 按优先级取用）。
			toolGovernTodoActHw: "硬件操作",
			toolGovernTodoActBlender: "建模/渲染",
			toolGovernTodoActMcp: "外部能力",
			toolGovernTodoActSearch: "检索/读取",
			toolGovernTodoActCmd: "执行命令",
			toolGovernTodoActEdit: "修改文件",
			toolGovernTodoStep: "第 {n} 步",
			toolGovernTodoSuggest: "建议标记完成",
			toolGovernTodoSuggestHint: "工具 {tool} 刚执行完，和这一条任务相关；点一下只把这一条标成已完成，其余条目保持原样。",
			toolGovernTodoMarked: "已把第 {n} 条标记为完成。",
			toolGovernTryAgent: "Agent 自己也能调用这个规划（工具 plugin_console_auto_plan）；它调了之后是只出方案还是直接执行，看「高级设置 → 自动执行与灰度」。",
			toolGovernModeTagSuggest: "仅预览",
			toolGovernModeTagAutoRead: "只读自动",
			toolGovernModeTagAutoSafe: "安全自动",
			toolGovernModeTagFollow: "跟随宿主档位",
			toolGovernModeTagUnknown: "读不到宿主档位（按手动设置）",
			toolGovernPlanPlaceholder: "例如：对比水建模和联网资料，生成一份调研报告",
			toolGovernPlanSteps: "执行顺序",
			toolGovernPlanStepRequires: "依赖",
			toolGovernPlanJson: "查看 DAG JSON",
			toolGovernGroupsTitle: "协作组",
			toolGovernGroupsDesc: "系统按工具说明自动把功能相近的能力归为一组；任务来时从组里挑合适的配合，不会把整组都塞给模型。",
			toolGovernGroupsHelp: "分组只用于匹配当前任务，不会把整组工具一次性全部交给模型。",
			toolGovernGroupCount: "{n} 个能力",
			toolGovernOriginTaxonomy: "内置分类",
			toolGovernOriginAuto: "自动聚类",
			toolGovernOriginObserved: "轨迹观察",
			toolGovernOriginProposal: "采纳自建议",
			toolGovernOriginImport: "手动导入",
			toolGovernOriginCustom: "自定义",
			toolGovernOriginEvidence: "依据",
			toolGovernOriginEvidenceObserved: "同现于 {support} / {traces} 条轨迹",
			toolGovernGroupShowAll: "展开全部",
			toolGovernGroupCollapse: "收起",
			toolGovernGroupCustomTitle: "自定义协作组",
			toolGovernGroupCustomDesc: "自己定义一组要固定配合的能力；也可以改系统建议的分组名。",
			toolGovernAdvanced: "高级设置",
			toolGovernAdvancedDesc: "自动执行与灰度、组合工具、评测、工具上限与名单。不了解的话保持默认即可。",
			toolGovernAutoTitle: "自动执行与灰度",
			toolGovernAutoHelp: "控制自动分组、智能选工具与灰度发布的协作策略。",
			toolGovernAutoDesc: "决定规划出来的方案要不要直接执行，以及先给多少比例的会话试用。",
			toolGovernFollowHost: "跟随 DSH 权限档位（仅可查看 → 只读自动；工作区内修改 → 写操作走审批；完全权限 → 不再询问）",
			toolGovernFollowHostShort: "跟随档位",
			toolGovernFollowHostHint: "已跟随 DSH 权限档位，当前生效：{mode}。关掉后可手动选择。",
			toolGovernMaxReplans: "失败后最多重新规划次数",
			toolGovernLimitsTitle: "工具上限与名单",
			toolGovernLimitsHelp: "限制同时活跃的工具数量，并设置始终隐藏或始终固定的工具名单。",
			toolGovernLimitsDesc: "最多同时给模型多少个工具；隐藏 = 永远不给，固定 = 永远给。",
			toolGovernEvalDesc: "用固定任务集测一下筛选效果（不调用模型）。",
			toolGovernNamingSuggest: "模型起名",
			toolGovernNamingBusy: "起名中…",
			toolGovernNamingDone: "已填入建议名称，确认后请点击采纳或改名",
			toolGovernNamingFailed: "模型起名失败",
			toolGovernNamingEnableHint: "请先在高级设置开启「模型起名建议」",
			toolGovernModelNamingEnabled: "模型起名建议（只填草稿，不自动采纳）",
			toolGovernModelNamingDesc: "起名时附带工具描述（隐私提示：默认只发工具名）",
			toolGovernModelNamingHint: "默认只向模型发送工具名和原标签；勾选附带描述且配置开启后才发送工具说明。",
			toolGovernApiModeTitle: "Agent 调用方式说明",
			toolGovernGroupManageTitle: "自定义组管理",
			toolGovernProposalKindNew: "新增",
			toolGovernProposalKindMerge: "合并",
			toolGovernProposalKindRemove: "移出",
		};
		const en = {
			toolGovernNavOverview: "Overview",
			toolGovernNavTools: "Visible tools",
			toolGovernNavGroups: "Groups & reflection",
			toolGovernNavPlanning: "Planning",
			toolGovernNavAdvanced: "Advanced",
			toolGovernNavInspect: "Inspect session tools",
			toolGovernNavMain: "Current session",
			toolGovernNavChild: "Subagent",
			toolGovernNavReadOnly: "Read-only view. The main session stays selected.",
			toolGovernNavScope: "Scope tools",
			toolGovernNavNoProposals: "No proposals yet. Suggestions appear after repeated tool use together.",
			toolGovernNavRefresh: "Refresh list",
			toolGovernNavNoTools: "No visible tools in this session.",
			toolGovernNavProposals: "Proposals",
			toolGovernLabel: "[tool govern]",
			toolGovernTitle: "Tool governance: expose task-relevant tools and reduce Schema bloat",
			toolGovernRunning: "Running",
			toolGovernWaiting: "Waiting for host tool services",
			toolGovernDisabled: "Disabled",
			toolGovernUnsupported: "Unsupported by current host",
			toolGovernConflict: "Tool name conflict: {names}",
			toolGovernError: "Error: {error}",
			toolGovernCatalog: "Tools",
			toolGovernActive: "Active",
			toolGovernSchemaBytes: "Recent Schema",
			toolGovernFailed: "Failed calls",
			toolGovernMaxActive: "Maximum active tools",
			toolGovernBypassed: "Only {n} tools (below {min}); restriction skipped because search/activation overhead is not worthwhile at this size",
			toolGovernEvalTitle: "Golden task evaluation (M3)",
			toolGovernEvalRun: "Run evaluation",
			toolGovernEvalEmpty: "No evaluation yet",
			toolGovernEvalSummary: "{count} tasks · recall {recall} · precision {precision} · avg active {active} · schema {bytes}B (-{reduction}%)",
			toolGovernEvalNote: "Retrieval-level evaluation only; it does not call a model. End-to-end success still needs a real-session A/B.",
			toolGovernHidden: "Hidden tools (one per line)",
			toolGovernPinned: "Pinned tools (one per line)",
			toolGovernOptimize: "Collapse extra whitespace in tool descriptions",
			toolGovernSave: "Save settings",
			toolGovernSaved: "Tool governance settings saved",
			toolGovernToggleOn: "Tool governance enabled",
			toolGovernToggleOff: "Tool governance disabled",
			toolGovernSwitchOn: "Tool governance is on",
			toolGovernSwitchOff: "Tool governance is off",
			toolGovernSwitchEnable: "Turn on",
			toolGovernSwitchDisable: "Turn off",
			toolGovernSwitchHint: "Turning it off releases restrictions and restores the host's original tool view; turning it on re-applies the policy.",
			toolGovernEnableLabel: "Enable tool governance",
			toolGovernModeCompat: "Compat: call governance only",
			toolGovernModeFull: "Full",
			toolGovernCompatHint: "Compat mode: this session predates tool governance. Calls are governed; upgrade this session once (then it stays full), or use a new session.",
			toolGovernLegacyHint: "Compat mode: calls are governed; search/activate needs a new session.",
			toolGovernLoading: "Loading tool governance status…",
			toolGovernLoadFailed: "Failed to load tool governance state",
			toolGovernSchemaTitle: "Schema optimization studio",
			toolGovernSchemaSummary: "{tools} tools · {withIssues} with issues · {high} high priority · {bytes} bytes",
			toolGovernSchemaIssues: "Issues",
			toolGovernSchemaApply: "Apply description",
			toolGovernSchemaApplied: "Description applied; it takes effect on the next model request",
			toolGovernSchemaEmpty: "No Schema issues found.",
			toolGovernCompositeTitle: "Composite tools",
			toolGovernCompositeDesc: "Declarative JSON: names use the plugin_console_ prefix and each step tool runs through the native execution pipeline. With mode set to dag, use id/requires for dependencies, produces for artifacts, and ${steps.<id>.<artifact>} for handoff.",
			toolGovernCapabilityTitle: "Capability collaboration groups",
			toolGovernCapabilityDesc: "Automatically identifies related capabilities from tool descriptions, parameters, and domain terms. Groups guide task matching; they do not expose every member.",
			toolGovernCapabilityEmpty: "No collaboration groups were identified yet.",
			toolGovernCapabilityConfidence: "Confidence {value}%",
			toolGovernCapabilityAutoGroup: "Automatically group related capabilities",
			toolGovernCapabilitySmartSelection: "Select capabilities intelligently for the task",
			toolGovernCapabilitySticky: "Sticky tool set (recommended for long sessions)",
			toolGovernStickyHint: "The visible tool set changes only on the first task, explicit activation, or Reselect tools; task wording and tool results no longer trigger recomputation, so the prompt cache is not invalidated every step.",
			toolGovernReselect: "Reselect tools",
			toolGovernReselectDone: "Tool set reselected for the current task",
			toolGovernReselectFailed: "Reselect failed: {error}",
			toolGovernExposureWarning: "This session's visible tool set changed {n} times; in long sessions that can invalidate the prompt cache. Sticky mode is on by default; click Reselect tools to follow a new task.",
			toolGovernGroupProposalsTitle: "Reflection proposals (nothing applies until adopted)",
			toolGovernGroupAdopt: "Adopt",
			toolGovernGroupAdoptAll: "Adopt all ({n})",
			toolGovernGroupAdoptAllDone: "Adopted {n} proposals (failed {failed})",
			toolGovernGroupAdoptFailed: "Adopt failed: {error}",
			toolGovernGroupAdopted: "Adopted: {label}",
			toolGovernGroupRename: "Rename",
			toolGovernMembers: "Edit members",
			toolGovernFilter: "Search tool names or descriptions",
			toolGovernCancel: "Cancel",
			toolGovernMemberSave: "Save members",
			toolGovernSamples: "Member failures / calls in the last 500 events · Before {before} · After {after}",
			toolGovernFilterGroup: "Find a group or tool",
			toolGovernGroupDelete: "Delete",
			toolGovernGroupDeleted: "Group deleted: {label}",
			toolGovernGroupDeleteConfirm: "Delete custom group \"{label}\"? Only the group is removed; plugins stay installed.",
			toolGovernGroupGoMarket: "Open market",
			toolGovernGroupFailed: "Action failed: {error}",
			toolGovernMaxShared: "Shared pool cap",
			toolGovernSharedDecay: "Shared pool reclaim days (unused)",
			toolGovernSharedPool: "Shared pool (always visible, not counted)",
			toolGovernSharedCandidates: "Probation (candidates, not in pool)",
			toolGovernSharedPoolEmpty: "Shared pool is empty (appears after cross-session reuse or manual config)",
			toolGovernGroupImportTitle: "Import a custom collaboration group",
			toolGovernGroupImportHint: "Paste JSON: { \"id\": \"my-flow\", \"label\": \"My flow\", \"members\": [\"hw_get_assembly\", \"web_search\"] }. Missing members list their package so you can install them from 功能包 → Plugin market.",
			toolGovernGroupImportBtn: "Import group",
			toolGovernGroupImportDone: "Imported group: {label}",
			toolGovernGroupImportMissing: "{n} missing: {list} (search and install in the plugin market)",
			toolGovernGroupImportInvalid: "Invalid JSON: {error}",
			toolGovernGroupExport: "Share / Export JSON",
			toolGovernGroupExportDone: "Exported: {members} members · {plugins} mapped plugin packages",
			toolGovernGroupExportCopied: "; copied to clipboard",
			toolGovernGroupExportManual: "; clipboard unavailable; copy the JSON below",
			toolGovernGroupMemberCount: "{total} members · {available} currently available",
			toolGovernMemberUnavailable: "Currently unavailable",
			toolGovernInternalTool: "Governance internal tool",
			toolGovernGroupRecheck: "Sync missing members",
			toolGovernGroupRecheckDone: "Added {added} member(s); {missing} still missing",
			toolGovernGroupMissingHint: "Original members not currently in the capability view. Install packages from the market, then sync members:",
			toolGovernGroupInstallBtn: "Install missing plugin (confirm)",
			toolGovernGroupInstallConfirm: "Install plugin package {pkg}? The host runs the install job in the background; no other packages are installed automatically.",
			toolGovernGroupInstallCancelled: "Install cancelled; nothing was installed.",
			toolGovernGroupInstallRunning: "Installing {pkg}…",
			toolGovernGroupInstallDone: "Installed {pkg}. Reload the panel or click Sync missing members to refresh group members.",
			toolGovernGroupInstallFailed: "Install failed ({pkg}): {error}",
			toolGovernMarketFallback: "Could not open the market; search in the plugin market for: {query}",
			toolGovernGroupInstallInvalid: "No valid npm package name; use Open market to search instead.",
			toolGovernPlanningMode: "Automatic planning execution mode",
			toolGovernPlanningSuggest: "Preview plans only (default)",
			toolGovernPlanningAutoRead: "Execute read-only plans automatically",
			toolGovernPlanningAutoSafe: "Execute safe plans automatically (host reviews writes; full access runs directly)",
			toolGovernRolloutPercent: "Capability semantics rollout (%)",
			toolGovernAutoRollback: "Auto rollback when failure rate exceeds threshold",
			toolGovernRollbackActive: "Capability semantics and automatic execution were rolled back.",
			toolGovernPlanTitle: "Task planner",
			toolGovernPlanDesc: "Generate a previewable collaboration DAG from capability groups and task templates. Dependencies, artifacts, and document output compatibility are checked before apply.",
			toolGovernPlanPreview: "Preview steps",
			toolGovernPlanApply: "Apply plan",
			toolGovernPlanReady: "Plan is ready to preview and apply.",
			toolGovernPlanFailed: "No plan could be generated. Review the capability and compatibility notes.",
			toolGovernPlanGroups: "Groups",
			toolGovernPlanCapabilities: "Capabilities",
			toolGovernCompositeSave: "Save composites",
			toolGovernCompositeSaved: "Composite tools saved",
			toolGovernCompositeInvalid: "Invalid composite JSON",
			toolGovernCompositeEdit: "Edit JSON",
			toolGovernCompositeHide: "Hide JSON",
			toolGovernCapWarning: "Host-provided tools may cause the visible count to exceed the configured limit.",
			toolGovernCodeModeOverrideWarning: "Code Mode native SDK descriptions do not support overrides; description overrides apply only in native tool mode.",
			toolGovernHeading: "Tools and collaboration",
			toolGovernHeadingSub: "Filter plugin tools for the current task. Core host tools stay available.",
			toolGovernGraph: "Connections",
			toolGovernGraphHint: "Groups on the left connect to their tool sources on the right. Select either to filter by membership.",
			toolGovernList: "Groups",
			toolGovernNoMatches: "No matching groups",
			toolGovernAll: "All",
			toolGovernLocal: "Local tools",
			toolGovernExample: "Try example",
			toolGovernSessionTag: "Session {id}",
			toolGovernPermTitle: "Host permission",
			toolGovernPermReadOnly: "Read-only",
			toolGovernPermWorkspace: "Workspace write",
			toolGovernPermFull: "Full access",
			toolGovernPermUnknown: "Unknown",
			toolGovernApprovalNever: "Approval: never",
			toolGovernApprovalAsk: "Approval: ask",
			toolGovernPermHint: "Resolved per session (sandbox + approval)",
			toolGovernStatusHelp: "When off, the agent sees every original host tool without task-based filtering, grouping, or count limits.",
			toolGovernDisabledHint: "Off: the agent now sees every host tool.",
			toolGovernStatActive: "Tools given to the model",
			toolGovernStatActiveHint: "{catalog} in the global catalog",
			toolGovernStatSchema: "Visible parameter schemas",
			toolGovernStatSchemaHint: "Waiting for session tools",
			toolGovernStatReduction: "Estimated full size {bytes} B · {pct}% saved",
			toolGovernStatFailed: "Recent failures (all sessions)",
			toolGovernStatFailedHint: "{total} calls in total",
			toolGovernTryTitle: "Preview task steps",
			toolGovernTryDesc: "Describe a task in one sentence; it picks the capabilities that can cooperate and orders them. Preview only — nothing runs until you apply.",
			toolGovernActiveTitle: "Tools visible to this session",
			toolGovernCompatUpgrade: "Upgrade this session",
			toolGovernLearnedAliases: "Learned from usage: {n} terms (live, no confirmation)",
			toolGovernSemanticBridge: "Local semantic bridge: 127.0.0.1:{port} · {status} (placeholder, waiting for a local model)",
			toolGovernSemanticRunning: "running",
			toolGovernSemanticStarting: "starting",
			toolGovernSemanticError: "port/start failed",
			toolGovernSemanticOff: "Local semantic bridge: disabled",
			toolGovernCompatUpgraded: "Upgraded: this session now uses full governance; effective next step.",
			toolGovernGroupCore: "Host tools",
			toolGovernGroupGovernance: "Governance",
			toolGovernGroupMcp: "MCP",
			toolGovernGroupPlugin: "Third-party",
			toolGovernGroupMore: "+{n} more",
			toolGovernGroupLess: "Collapse",
			toolGovernTodosOpen: "{active} in progress · {pending} pending",
			toolGovernTodosDone: "{n} done",
			toolGovernTodosShowDone: "Show done",
			toolGovernTodosHideDone: "Hide done",
			toolGovernActiveCopy: "Copy list",
			toolGovernActiveCopied: "Copied",
			toolGovernActiveCompare: "Compare last",
			toolGovernActiveNoPrev: "Snapshot saved; click again next time to compare.",
			toolGovernActiveDiff: "Since last: +{added} / -{removed}",
			toolGovernTodoPlan: "Pick tools",
			toolGovernTodosWrite: "Write to todo list",
			toolGovernTodosConfirmBtn: "Confirm overwrite",
			toolGovernTodosConfirm: "{n} unfinished todo(s) exist; click again to overwrite them.",
			toolGovernTodosWritten: "Wrote {n} todo(s) — the chat todo panel is synced.",
			toolGovernTodosNoSession: "No selected session; cannot write the todo list.",
			toolGovernTodosEmpty: "This plan has no steps to write.",
			toolGovernActiveHint: "The task-narrowed surface; host tools such as read/write/bash and the governance tools are always kept.",
			toolGovernTodosTitle: "This session's todo list",
			toolGovernTodosUse: "Use list as task",
			toolGovernTodosHint: "Read from todo_write (the same list the conversation panel shows); read-only — never rewritten here.",
			// Human-readable action words for plan steps (planStepText priority order).
			toolGovernTodoActHw: "Hardware action",
			toolGovernTodoActBlender: "Modeling/rendering",
			toolGovernTodoActMcp: "External capability",
			toolGovernTodoActSearch: "Search/read",
			toolGovernTodoActCmd: "Run command",
			toolGovernTodoActEdit: "Edit file",
			toolGovernTodoStep: "Step {n}",
			toolGovernTodoSuggest: "Mark done?",
			toolGovernTodoSuggestHint: "Tool {tool} just ran and relates to this todo; clicking marks only this item done and keeps the rest as-is.",
			toolGovernTodoMarked: "Marked item {n} as done.",
			toolGovernTryAgent: "The agent can call this planner itself (tool plugin_console_auto_plan); whether that only returns a plan or actually runs is decided by Advanced settings → Auto execution and rollout.",
			toolGovernModeTagSuggest: "Preview only",
			toolGovernModeTagAutoRead: "Auto read-only",
			toolGovernModeTagAutoSafe: "Auto safe",
			toolGovernModeTagFollow: "Follows host level",
			toolGovernModeTagUnknown: "host level unavailable (manual setting)",
			toolGovernPlanPlaceholder: "e.g. compare water modeling with web sources and write a research report",
			toolGovernPlanSteps: "Execution order",
			toolGovernPlanStepRequires: "Depends on",
			toolGovernPlanJson: "Show DAG JSON",
			toolGovernGroupsTitle: "Collaboration groups",
			toolGovernGroupsDesc: "Capabilities that do similar things are grouped by their descriptions; a task picks the right ones from a group instead of getting the whole group.",
			toolGovernGroupsHelp: "Groups only drive task matching; the whole group is never exposed to the model at once.",
			toolGovernGroupCount: "{n} capabilities",
			toolGovernOriginTaxonomy: "Built-in category",
			toolGovernOriginAuto: "Auto-clustered",
			toolGovernOriginObserved: "Observed",
			toolGovernOriginProposal: "Adopted from a suggestion",
			toolGovernOriginImport: "Imported by hand",
			toolGovernOriginCustom: "Custom",
			toolGovernOriginEvidence: "Evidence",
			toolGovernOriginEvidenceObserved: "Co-occurs in {support} / {traces} trace(s)",
			toolGovernGroupShowAll: "Show all",
			toolGovernGroupCollapse: "Collapse",
			toolGovernGroupCustomTitle: "Custom groups",
			toolGovernGroupCustomDesc: "Define a set of capabilities that should always cooperate, or rename a suggested group.",
			toolGovernAdvanced: "Advanced settings",
			toolGovernAdvancedDesc: "Auto execution and rollout, composite tools, evaluation, limits and lists. Defaults are fine if you are unsure.",
			toolGovernAutoTitle: "Auto execution and rollout",
			toolGovernAutoHelp: "Controls auto-grouping, smart selection, and rollout behavior for suggestions.",
			toolGovernAutoDesc: "Decides whether a generated plan runs directly, and what share of sessions tries it first.",
			toolGovernFollowHost: "Follow the DSH permission level (read-only → auto read-only; workspace write → writes need approval; full access → no prompts)",
			toolGovernFollowHostShort: "Follow level",
			toolGovernFollowHostHint: "Following the DSH permission level; currently: {mode}. Turn it off to choose manually.",
			toolGovernMaxReplans: "Maximum replans after a failure",
			toolGovernLimitsTitle: "Limits and lists",
			toolGovernLimitsHelp: "Set the maximum number of active tools and choose tools that stay hidden or pinned.",
			toolGovernLimitsDesc: "How many tools the model may see at once; hidden = never, pinned = always.",
			toolGovernEvalDesc: "Measures the selection quality on a fixed task set (no model calls).",
			toolGovernNamingSuggest: "Suggest name",
			toolGovernNamingBusy: "Suggesting…",
			toolGovernNamingDone: "Suggestion filled into the draft; click Adopt or Rename to apply",
			toolGovernNamingFailed: "Model naming failed",
			toolGovernNamingEnableHint: "Enable model naming suggestions in Advanced settings first",
			toolGovernModelNamingEnabled: "Model naming suggestions (draft only, never auto-applied)",
			toolGovernModelNamingDesc: "Include tool descriptions when naming (privacy: tool names only by default)",
			toolGovernModelNamingHint: "Only tool names and current labels are sent by default; descriptions require both switches.",
			toolGovernApiModeTitle: "Agent invocation mode",
			toolGovernGroupManageTitle: "Custom group management",
			toolGovernProposalKindNew: "New",
			toolGovernProposalKindMerge: "Merge",
			toolGovernProposalKindRemove: "Remove",
		};

		const panelStyles = {
			nameWrap: "pc_nameWrap",
			govHead: "pc_govHead",
			govTitle: "pc_govTitle",
			govSub: "pc_govSub",
			card: "pc_card",
			cardHead: "pc_cardHead",
			cardTitle: "pc_cardTitle",
			hint: "pc_hint",
			help: "pc_help",
			statGrid: "pc_statGrid",
			stat: "pc_stat",
			statValue: "pc_statValue",
			statLabel: "pc_statLabel",
			pillRow: "pc_pillRow",
			groupCard: "pc_groupCard",
			stepList: "pc_stepList",
			step: "pc_step",
			stepTop: "pc_stepTop",
			checkRow: "pc_checkRow",
			field: "pc_field",
		};
		// 样式随面板挂载和移除；弹层进入浏览器顶层，不受工具栏的层叠和动画影响。
		const css = `
			.pc_govDialog {position:fixed;inset:0;display:flex;align-items:center;justify-content:center;width:100%;height:100%;max-width:none;max-height:none;margin:0;padding:0;border:none;background:transparent;color:var(--dsw-alias-label-primary)}
			.pc_govDialog::backdrop {background:color-mix(in srgb,var(--dsw-alias-label-primary) 30%,transparent)}
			.pc_govInline {margin:4px 0 8px;padding-top:10px;border-top:1px solid var(--dsw-alias-border-l2)}
			.pc_govern .pc_govHead{display:flex;align-items:flex-start;gap:10px}
			.pc_govern .pc_govTitle{margin:0;font-size:15px;font-weight:600;line-height:22px}
			.pc_govern .pc_govSub{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px;margin:2px 0 0}
			.pc_govern .pc_card{border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-3);border-radius:10px;padding:12px;display:flex;flex-direction:column;gap:8px;min-width:0}
			.pc_govern .pc_cardHead{display:flex;align-items:center;gap:8px;min-width:0}
			.pc_govern .pc_cardTitle{font-size:13px;font-weight:600;line-height:20px;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
			.pc_govern .pc_hint{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px;margin:0}
			.pc_govern .pc_help{color:var(--dsw-alias-label-tertiary);border:1px solid var(--dsw-alias-border-l2);border-radius:999px;font-size:10px;line-height:14px;padding:0 5px;cursor:help;flex:none}
			.pc_govern .pc_nav {display:flex;flex-wrap:wrap;gap:4px;padding:4px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l2);border-radius:12px}
			.pc_govern .pc_nav button {flex:1 1 auto;cursor:pointer;color:var(--dsw-alias-label-tertiary);background:transparent;border:1px solid transparent;font:inherit;font-size:13px;line-height:20px;padding:7px 10px;border-radius:8px}
			.pc_govern .pc_nav button[aria-pressed=true] {background:var(--dsw-alias-bg-layer-3);color:var(--gov-accent);font-weight:600;box-shadow:0 1px 3px #0001;border-color:var(--dsw-alias-border-l2)}
			.pc_govern .pc_nav button:hover {color:var(--gov-accent)}
			.pc_govern .pc_nav button:focus-visible {outline:2px solid var(--gov-accent);outline-offset:1px}
			.pc_govern .pc_nav b {font-size:11px;padding:2px 6px;border-radius:12px;color:var(--gov-accent);background:color-mix(in srgb,var(--gov-accent) 12%,transparent)}
			.pc_govern [data-gov-page][hidden]{display:none}
			.pc_govern [data-gov-page]{display:flex;flex-direction:column;gap:12px;min-width:0}
			.pc_govern .pc_statGrid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
			.pc_govern .pc_stat{border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-3);border-radius:10px;padding:10px 12px;display:flex;flex-direction:column;gap:2px;min-width:0}
			.pc_govern .pc_statValue{font-size:18px;font-weight:600;line-height:24px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
			.pc_govern .pc_statLabel{color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px}
			.pc_govern .pc_pillRow{display:flex;flex-wrap:wrap;gap:4px;align-items:center}
			.pc_govern .pc_groupCard{border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);border-radius:8px;padding:8px 10px;display:flex;flex-direction:column;gap:6px;min-width:0}
			.pc_govern .pc_stepList{display:flex;flex-direction:column;gap:6px}
			.pc_govern .pc_step{border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);border-radius:8px;padding:8px 10px;display:flex;flex-direction:column;gap:2px}
			.pc_govern .pc_stepTop{display:flex;align-items:center;gap:6px;min-width:0}
			.pc_govern .pc_nameWrap{font-size:13px;font-weight:600;line-height:20px;flex:1;min-width:0;word-break:break-all}
			.pc_govern .pc_checkRow{display:flex;align-items:center;gap:6px;font-size:12px;line-height:18px}
			.pc_govern .pc_field{display:flex;flex-direction:column;gap:4px;font-size:12px;line-height:18px}
			.pc_govern {container-type:inline-size;--gov-accent:var(--dsw-alias-brand-primary,var(--dsw-alias-state-business-primary));font-variant-numeric:tabular-nums}
			.pc_govern *, .pc_govern *::before, .pc_govern *::after {box-sizing:border-box}
			.pc_govern .pc_govHead,.pc_govern .pc_cardHead {flex-wrap:wrap}
			.pc_govern .pc_govTitle {font-size:20px;line-height:28px;letter-spacing:.01em}
			.pc_govern .pc_card,.pc_govern .pc_stat {padding:14px;border-radius:12px}
			.pc_govern .pc_statValue {font-size:22px;line-height:32px}
			.pc_govern .pc_tag {max-width:100%;overflow-wrap:anywhere;white-space:normal}
			.pc_govern .pc_noteInput {border-radius:8px;padding:8px 10px}
			.pc_govern .pc_cardTitle {min-width:95px;white-space:normal}
			.pc_govern .pc_toggle:not(:disabled):hover,.pc_govern [aria-pressed=true].pc_toggle {border-color:var(--gov-accent);color:var(--gov-accent)}
			.pc_govern .pc_toggle:focus-visible,.pc_govern .pc_noteInput:focus-visible {outline:2px solid var(--gov-accent);outline-offset:2px}
			.pc_govern [data-tool-govern-status=running]{border-inline-start:3px solid var(--gov-accent)}
			.pc_govern .pc_switch[data-on=true]{background:var(--dsw-alias-state-success-primary,var(--gov-accent));border-color:transparent}
			.pc_govern .pc_switch[data-on=false]{background:var(--dsw-alias-fill-secondary,var(--dsw-alias-label-tertiary))}
			.pc_govern .pc_toggle[aria-pressed=true] {background:color-mix(in srgb,var(--gov-accent) 9%,transparent)}
			.pc_govern .pc_stat:nth-child(2) .pc_statValue {color:var(--gov-accent)}
			.pc_govern progress {display:block;border:none;border-radius:6px;overflow:hidden;margin-top:5px}
			.pc_govern progress::-webkit-progress-bar{background:var(--dsw-alias-border-l2)}
			.pc_govern progress::-webkit-progress-value{background:var(--gov-accent)}
			.pc_govern .pc_groupCard {padding:11px;gap:8px}
			.pc_govern .pc_graphRow {display:grid;grid-template-columns:minmax(0,1fr) 28px minmax(0,1fr);gap:4px;align-items:center}
			.pc_govern .pc_graphRow button {overflow-wrap:anywhere;text-align:left;align-self:center}
			.pc_govern .pc_graphEdge {height:2px;background:var(--gov-accent);position:relative}
			.pc_govern .pc_graphEdge:after,.pc_govern .pc_graphEdge:before {content:"";position:absolute;width:6px;height:6px;top:-2px;background:var(--gov-accent);border-radius:50%}
			.pc_govern .pc_graphEdge:after {right:0}
			@container(max-width:520px){
				.pc_govern .pc_statGrid {grid-template-columns:1fr 1fr}
				.pc_govern .pc_nav button {flex:1 1 28%;padding:6px 4px}
				.pc_govern .pc_statValue {white-space:normal;overflow-wrap:anywhere}
				.pc_govern .pc_statValue {font-size:17px}
				.pc_govern .pc_stat {padding:9px}
				.pc_govern .pc_govHead>div:first-child {flex-basis:100%!important}
			}`;

		// 可见工具分组：97 个名字平铺会糊成一片。只按来源分四类，核心工具从名单判定。
		const VISIBLE_CORE_TOOLS = new Set([
			"read", "write", "edit", "str_replace_editor", "glob", "grep", "bash", "pwsh",
			"web_search", "web_fetch", "read_image", "present", "skill", "todo_write",
			"job_output", "job_list", "job_kill", "ask_user_question", "run_code", "plugin_manager",
			"list_agents", "send_message", "list_subagent_models", "subagent", "subagent_fork",
			"get_goal", "create_goal", "update_goal", "enter_worktree", "exit_worktree",
		]);
		function groupVisibleTools(names) {
			const groups = [
				{ id: "core", labelKey: "toolGovernGroupCore", items: [] },
				{ id: "governance", labelKey: "toolGovernGroupGovernance", items: [] },
				{ id: "mcp", labelKey: "toolGovernGroupMcp", items: [] },
				{ id: "plugin", labelKey: "toolGovernGroupPlugin", items: [] },
			];
			for (const raw of Array.isArray(names) ? names : []) {
				const name = String(raw);
				if (name.startsWith("plugin_console_")) groups[1].items.push(name);
				else if (name.startsWith("mcp__")) groups[2].items.push(name);
				else if (VISIBLE_CORE_TOOLS.has(name)) groups[0].items.push(name);
				else groups[3].items.push(name);
			}
			return groups.filter((group) => group.items.length > 0);
		}

		// 计划步骤 → 人话动作。纯函数（测试可直接调用），优先级：
		// ① 同能力协作组的 label；② step.capability；③ 工具名前缀动作词 + 工具名细节；④ 第 N 步。
		const PLAN_STEP_ACTIONS = [
			["hw_", "toolGovernTodoActHw"],
			["blender_", "toolGovernTodoActBlender"],
			["mcp__", "toolGovernTodoActMcp"],
			["grep", "toolGovernTodoActSearch"],
			["read", "toolGovernTodoActSearch"],
			["glob", "toolGovernTodoActSearch"],
			["bash", "toolGovernTodoActCmd"],
			["pwsh", "toolGovernTodoActCmd"],
			["write", "toolGovernTodoActEdit"],
			["edit", "toolGovernTodoActEdit"],
		];
		function planStepText(plan, step, index, t) {
			const tr = typeof t === "function" ? t : (key) => (typeof zh[key] === "string" ? zh[key] : key);
			const tool = typeof step?.tool === "string" ? step.tool : "";
			const capability = typeof step?.capability === "string" ? step.capability : "";
			const groups = Array.isArray(plan?.groups) ? plan.groups : [];
			// ① 计划里同 capability 的协作组：成员含该工具，或组 id / capability 字段对得上。
			const group = groups.find((item) => item !== null && typeof item === "object" && typeof item.label === "string"
				&& (item === step
					|| (tool !== "" && Array.isArray(item.members) && item.members.some((member) => member?.name === tool))
					|| (capability !== "" && (item.capability === capability || item.id === capability))));
			if (group !== undefined) return group.label;
			if (typeof step?.label === "string" && step.label !== "") return step.label;
			// ② capability 是计划里已经算好的能力名，比工具名更接近任务。
			if (capability !== "") return capability;
			// ③ 工具名前缀给中文动作词，工具名只作为细节保留。
			if (tool !== "") {
				const action = PLAN_STEP_ACTIONS.find(([prefix]) => tool.startsWith(prefix));
				if (action !== undefined) return tr(action[1]) + "：" + tool;
			}
			// ④ 认不出工具就不硬编动作，退回「第 N 步」——绝不直接甩原始 tool_7。
			const number = (Number.isFinite(index) && index >= 0 ? Math.trunc(index) : 0) + 1;
			return tr("toolGovernTodoStep").split("{n}").join(String(number));
		}

		const CLIENT_NPM_PACKAGE_RE = /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/u;
		const CLIENT_PLUGIN_HINTS = [
			["mcp__openviking__", "@openviking/dsh-memory-plugin", "openviking"],
			["hw_", "@noob-stupid/dsh-breadboard", "breadboard"],
			["connection_", "@noob-stupid/dsh-connection-card-host", "connection-card"],
			["plugin_console_", "@noob-stupid/dsh-plugin-console", "plugin-console"],
		];
		function isGovernanceInternalTool(name) {
			const text = String(name ?? "");
			return text === "run_code" || text.startsWith("plugin_console_");
		}
		function isCustomLikeGroup(group) {
			return group?.kind === "custom" || group?.origin === "import" || group?.origin === "proposal" || group?.origin === "custom" || group?.origin === "adopted";
		}
		function clientSearchQuery(name) {
			const text = String(name ?? "").trim();
			const mcp = /^mcp__([a-z0-9_-]+)__/iu.exec(text);
			if (mcp) return mcp[1].toLowerCase();
			const parts = text.split("_").filter(Boolean);
			if (parts.length === 0) return text;
			return parts[0].length >= 4 ? parts[0].toLowerCase() : parts.slice(0, 2).join("_").toLowerCase();
		}
		// 卡片上的缺失项候选：优先用组里保存的对方声明（declared），其次已知前缀提示；都未知只给搜索词。
		function clientMissingCandidate(name, configGroup) {
			const declared = Array.isArray(configGroup?.importManifest?.declaredPlugins) ? configGroup.importManifest.declaredPlugins : [];
			for (const plugin of declared) {
				if (plugin && typeof plugin.packageName === "string" && CLIENT_NPM_PACKAGE_RE.test(plugin.packageName) && Array.isArray(plugin.tools) && plugin.tools.includes(name)) {
					return { name, packageName: plugin.packageName, ...(plugin.version ? { version: plugin.version } : {}), ...(plugin.repo ? { repo: plugin.repo } : {}), query: plugin.packageName, source: "declared" };
				}
			}
			const hint = CLIENT_PLUGIN_HINTS.find(([prefix]) => name.startsWith(prefix));
			if (hint) return { name, packageName: hint[1], query: hint[2], source: "hint" };
			return { name, packageName: null, query: clientSearchQuery(name), source: "search" };
		}

		function ToolGovernanceSection({ t, sessionId, styles, call, copyToClipboard, onMarketJump, onState }) {
			const [state, setState] = react.useState(null);
			const [loadError, setLoadError] = react.useState(null);
			const requestId = react.useRef(0);
			const selectedId = react.useRef(sessionId);
			selectedId.current = sessionId;
			const [busy, setBusy] = react.useState(false);
			const [note, setNote] = react.useState(null);
			const [maxActive, setMaxActive] = react.useState(12);
			const [sharedMax, setSharedMax] = react.useState(8);
			const [sharedDecay, setSharedDecay] = react.useState(14);
			const [hidden, setHidden] = react.useState("");
			const [pinned, setPinned] = react.useState("");
			const [optimize, setOptimize] = react.useState(true);
			const [autoGroup, setAutoGroup] = react.useState(true);
			const [smartSelection, setSmartSelection] = react.useState(true);
			const [stickySelection, setStickySelection] = react.useState(true);
			const [planningMode, setPlanningMode] = react.useState("auto-safe");
			const [followHost, setFollowHost] = react.useState(true);
			const [maxReplans, setMaxReplans] = react.useState(3);
			const [rolloutPercent, setRolloutPercent] = react.useState(100);
			const [autoRollback, setAutoRollback] = react.useState(false);
			const [taskText, setTaskText] = react.useState("");
			const [plan, setPlan] = react.useState(null);
			const [planBusy, setPlanBusy] = react.useState(false);
			const [schemaReport, setSchemaReport] = react.useState(null);
			const [schemaDrafts, setSchemaDrafts] = react.useState({});
			const [schemaBusy, setSchemaBusy] = react.useState(false);
			const [compositeJson, setCompositeJson] = react.useState("[]");
			const [compositeBusy, setCompositeBusy] = react.useState(false);
			const [evaluation, setEvaluation] = react.useState(null);
			const [evalBusy, setEvalBusy] = react.useState(false);
			// Schema 优化工作室默认收起（问题多时列表很长，用户 2026-12-02 要求可收起展开）。
			const [schemaOpen, setSchemaOpen] = react.useState(false);
			const [compositeOpen, setCompositeOpen] = react.useState(false);
			const [groupLabelDrafts, setGroupLabelDrafts] = react.useState({});
			const [modelNamingEnabled, setModelNamingEnabled] = react.useState(false);
			const [modelNamingDesc, setModelNamingDesc] = react.useState(false);
			const [namingBusyKey, setNamingBusyKey] = react.useState(null);
			const [namingNote, setNamingNote] = react.useState(null);
			const [memberEdit, setMemberEdit] = react.useState(null);
			const [connections, setConnections] = react.useState(false);
			const [groupFocus, setGroupFocus] = react.useState(null);
			const [groupFilter, setGroupFilter] = react.useState("");
			const [groupBusy, setGroupBusy] = react.useState(false);
			// 2026-12-08 面板重排：默认只留「开关 + 效果数字 + 试一试 + 协作组」，
			// 其余收进默认收起的折叠区；能力组成员超过 6 个时先只显示前 6 个。
			const [page, setPage] = react.useState("overview");
			const [inspectId, setInspectId] = react.useState(null);
			const [advancedOpen, setAdvancedOpen] = react.useState(false);
			const [customOpen, setCustomOpen] = react.useState(false);
			const [planJsonOpen, setPlanJsonOpen] = react.useState(false);
			// 只读：当前会话被治理后的可见工具名单（用来核对 host 工具有没有被误裁）。
			const [activeToolsOpen, setActiveToolsOpen] = react.useState(false);
			const [toolsCopied, setToolsCopied] = react.useState(false);
			const [toolDiff, setToolDiff] = react.useState(null);
			const [todoWriteBusy, setTodoWriteBusy] = react.useState(false);
			const [todoWriteArmed, setTodoWriteArmed] = react.useState(false);
			const [toolGroupOpen, setToolGroupOpen] = react.useState({});
			const [showDoneTodos, setShowDoneTodos] = react.useState(false);
			const [sessionBusy, setSessionBusy] = react.useState(false);
			const [groupOpen, setGroupOpen] = react.useState({});
			// 被截断的列表必须留展开入口：建议 / Schema 问题 / 共享池原先都是硬切，没有办法看全。
			const [proposalOpen, setProposalOpen] = react.useState(false);
			const [groupAdoptNote, setGroupAdoptNote] = react.useState(null);
			const [schemaAll, setSchemaAll] = react.useState(false);
			const [sharedOpen, setSharedOpen] = react.useState(false);
			const [groupImportJson, setGroupImportJson] = react.useState("");
			const [groupImportBusy, setGroupImportBusy] = react.useState(false);
			const [groupImportNote, setGroupImportNote] = react.useState(null);
			const [groupImportMissing, setGroupImportMissing] = react.useState([]);
			const [groupImportMissingId, setGroupImportMissingId] = react.useState(null);
			const [groupShareNote, setGroupShareNote] = react.useState(null);
			const [groupShareText, setGroupShareText] = react.useState("");
			const [groupExportBusy, setGroupExportBusy] = react.useState(false);
			const [groupRecheckBusy, setGroupRecheckBusy] = react.useState(false);
			const [groupInstallBusy, setGroupInstallBusy] = react.useState(false);
			const [groupInstallNote, setGroupInstallNote] = react.useState(null);
			const formatToolGovern = (text, pairs) => {
				let out = String(text);
				for (const pair of pairs) out = out.split("{" + pair[0] + "}").join(String(pair[1]));
				return out;
			};
			const syncForm = (data) => {
				setState(data);
				if (data === null || data === undefined) return;
				if (typeof data.enabled === "boolean") onState?.(data);
				setMaxActive(Number(data.config?.maxActiveTools) || 12);
				setSharedMax(Number(data.config?.maxSharedTools ?? 8));
				setSharedDecay(Number(data.config?.sharedDecayDays ?? 14));
				setHidden((data.config?.hiddenTools ?? []).join("\n"));
				setPinned((data.config?.pinnedTools ?? []).join("\n"));
				setOptimize(data.config?.optimizeDescriptions !== false);
				setAutoGroup(data.config?.capabilitySemantics?.autoGroup !== false);
				setSmartSelection(data.config?.capabilitySemantics?.smartSelection !== false);
				setStickySelection(data.config?.capabilitySemantics?.stickySelection !== false);
				setPlanningMode(data.config?.capabilitySemantics?.planningMode ?? "auto-safe");
				setFollowHost(data.config?.capabilitySemantics?.followHostPermission !== false);
				setMaxReplans(Number(data.config?.capabilitySemantics?.maxReplans ?? 3));
				setRolloutPercent(Number(data.config?.capabilitySemantics?.rolloutPercent ?? 100));
				setAutoRollback(data.config?.capabilitySemantics?.autoRollback === true);
				setCompositeJson(JSON.stringify(data.config?.composites ?? [], null, 2));
				setModelNamingEnabled(data.config?.modelNaming?.enabled === true);
				setModelNamingDesc(data.config?.modelNaming?.shareDescriptions === true);
			};
			const load = async (options) => {
				const token = ++requestId.current;
				setLoadError(null);
				try {
					const suffix = typeof sessionId === "string" && sessionId !== "" ? "?sessionId=" + encodeURIComponent(sessionId) : "";
					const data = await call("/plugin-console/tool-governance/state" + suffix);
					if (typeof data?.enabled !== "boolean") throw new Error();
					if (token !== requestId.current || selectedId.current !== sessionId) return;
					if (options?.inspectOnly) setState((prev) => ({ ...prev, agents: data.agents, schemaUsage: data.schemaUsage }));
					else syncForm(data);
				}
				catch (error) {
					if (token !== requestId.current || selectedId.current !== sessionId) return;
					if (options?.inspectOnly) {
						setNote({ text: t("toolGovernLoadFailed"), level: "error" });
						return;
					}
					setState(null);
					setLoadError([t("toolGovernLoadFailed"), error?.message].filter(Boolean).join(": "));
				}
			};
			const afterSave = async (data) => {
				if (selectedId.current !== sessionId) return;
				if (sessionId && typeof data?.enabled === "boolean") onState?.(data);
				if (!data || sessionId) return load();
				requestId.current += 1;
				syncForm(data);
			};
			const loadSchema = async () => {
				try {
					const data = await call("/plugin-console/tool-governance/schema-report");
					if (data !== null) {
						setSchemaReport(data);
						const drafts = {};
						for (const item of data.items ?? []) drafts[item.name] = item.suggestedDescription ?? item.originalDescription ?? "";
						setSchemaDrafts(drafts);
					}
				} catch { /* 报告失败不影响上方开关与基础配置 */ }
			};
			const applyDescription = async (name) => {
				if (schemaBusy || state === null) return;
				const text = String(schemaDrafts[name] ?? "").replace(/\s+/gu, " ").trim();
				if (text === "") return;
				setSchemaBusy(true); setNote(null);
				try {
					const data = await call("/plugin-console/tool-governance/config", {
						descriptionOverrides: { ...(state.config?.descriptionOverrides ?? {}), [name]: text },
					});
					await afterSave(data);
					await loadSchema();
					setNote({ text: t("toolGovernSchemaApplied"), level: null });
				} catch (error) { setNote({ text: (error && error.message) || t("safetySwitchFailed"), level: "error" }); }
				finally { setSchemaBusy(false); }
			};
			react.useEffect(() => {
				selectedId.current = sessionId;
				setInspectId(null);
				setToolDiff(null);
				setToolsCopied(false);
				setToolGroupOpen({});
				setState(null);
				setNote(null);
				load();
				return () => { requestId.current += 1; selectedId.current = undefined; };
			}, [sessionId]);
			react.useEffect(() => { loadSchema(); loadEvaluation(); }, []);
			const loadEvaluation = async () => {
				try {
					const data = await call("/plugin-console/tool-governance/evaluation");
					if (data !== null) setEvaluation(data.evaluation ?? null);
				} catch { /* 评测失败不影响治理开关 */ }
			};
			const runEvaluation = async () => {
				if (evalBusy) return;
				setEvalBusy(true); setNote(null);
				try {
					const data = await call("/plugin-console/tool-governance/evaluation", {});
					setEvaluation(data?.evaluation ?? null);
					setNote({ text: t("toolGovernEvalRun") + " ✓", level: null });
				} catch (error) { setNote({ text: (error && error.message) || t("safetySwitchFailed"), level: "error" }); }
				finally { setEvalBusy(false); }
			};
			const adoptGroupProposal = async (proposal) => {
				if (groupBusy) return;
				setGroupBusy(true);
				try {
					const label = String(groupLabelDrafts[proposal.id] ?? proposal.label);
					const data = await call("/plugin-console/tool-governance/group-adopt", { proposalId: proposal.id, label });
					if (data === null || data.ok !== true) throw new Error((data && data.error) || "group-adopt failed");
					await afterSave(data.state);
					setGroupAdoptNote({ text: formatToolGovern(t("toolGovernGroupAdopted"), [["label", label]]), level: null });
				} catch (error) {
					setGroupAdoptNote({ text: formatToolGovern(t("toolGovernGroupAdoptFailed"), [["error", (error && error.message) || "?"]]), level: "error" });
				} finally { setGroupBusy(false); }
			};
			// 批量采纳：默认面板只显示 3 条，但「全部采纳（N 条）」永远覆盖**全部** new/merge 建议（计数同口径），
			// 与是否展开、当前显示几条无关；一条一条走同一个路由，最后只刷新一次；任何一条失败如实计数，不静默。
			const adoptAllProposals = async () => {
				if (groupBusy) return;
				const session = selectedId.current;
				setGroupBusy(true);
				setGroupAdoptNote(null);
				let done = 0;
				let failed = 0;
				try {
					for (const proposal of proposals.filter((item) => item?.kind === "new" || item?.kind === "merge")) {
						try {
							const label = String(groupLabelDrafts[proposal.id] ?? proposal.label);
							const data = await call("/plugin-console/tool-governance/group-adopt", { proposalId: proposal.id, label });
							if (data === null || data.ok !== true) throw new Error((data && data.error) || "group-adopt failed");
							done += 1;
						} catch { failed += 1; }
						if (selectedId.current !== session) return;
					}
					if (selectedId.current !== session) return;
					await load();
					if (selectedId.current !== session) return;
					setGroupAdoptNote({ text: formatToolGovern(t("toolGovernGroupAdoptAllDone"), [["n", String(done)], ["failed", String(failed)]]), level: failed > 0 ? "error" : null });
				} catch (error) {
					if (selectedId.current !== session) return;
					setGroupAdoptNote({ text: formatToolGovern(t("toolGovernGroupAdoptFailed"), [["error", (error && error.message) || "?"]]), level: "error" });
				} finally { setGroupBusy(false); }
			};
			const renameCustomGroup = async (group, edit = null) => {
				if (groupBusy) return;
				setGroupBusy(true);
				try {
					const label = String(groupLabelDrafts["rename:" + group.id] ?? group.label).trim();
					if (label === "") throw new Error("empty label");
					const data = await call("/plugin-console/tool-governance/group-rename", { id: group.id, label, ...(edit ? { members: edit.names, previousMembers: edit.initial } : {}) });
					if (data === null || data.ok !== true) throw new Error((data && data.error) || "group-rename failed");
					if (edit) setMemberEdit(null);
					await afterSave(data.state);
					setGroupAdoptNote({ text: formatToolGovern(t("toolGovernGroupAdopted"), [["label", label]]), level: null });
				} catch (error) {
					setGroupAdoptNote({ text: formatToolGovern(t("toolGovernGroupAdoptFailed"), [["error", (error && error.message) || "?"]]), level: "error" });
				} finally { setGroupBusy(false); }
			};
			const deleteCustomGroup = async (group) => {
				if (groupBusy) return;
				const label = String(group?.label ?? group?.id ?? "?");
				try {
					if (typeof window !== "undefined" && typeof window.confirm === "function"
						&& !window.confirm(formatToolGovern(t("toolGovernGroupDeleteConfirm"), [["label", label]]))) return;
				} catch {}
				setGroupBusy(true);
				try {
					const data = await call("/plugin-console/tool-governance/group-delete", { id: group.id });
					if (data === null || data.ok !== true) throw new Error((data && data.error) || "group-delete failed");
					await afterSave(data.state);
					setNote({ text: formatToolGovern(t("toolGovernGroupDeleted"), [["label", label]]), level: null });
				} catch (error) {
					setNote({ text: formatToolGovern(t("toolGovernGroupFailed"), [["error", (error && error.message) || "?"]]), level: "error" });
				} finally { setGroupBusy(false); }
			};
			const importGroup = async () => {
				if (groupImportBusy) return;
				setGroupImportBusy(true);
				setGroupImportNote(null);
				setGroupImportMissing([]);
				try {
					const parsed = JSON.parse(groupImportJson);
					const data = await call("/plugin-console/tool-governance/group-import", { group: parsed, apply: true });
					if (data === null || data.ok !== true) throw new Error((data && data.error) || t("toolGovernGroupImportInvalid"));
					const missing = Array.isArray(data.missing) ? data.missing : [];
					const missingText = missing.map((item) => item.packageName ? item.name + "（" + item.packageName + "）" : item.name).join("、");
					setGroupImportNote({
						text: formatToolGovern(t("toolGovernGroupImportDone"), [["label", data.group?.label ?? parsed?.id ?? "?"]])
							+ (missing.length === 0 ? "" : "；" + formatToolGovern(t("toolGovernGroupImportMissing"), [["n", String(missing.length)], ["list", missingText]])),
						level: null,
					});
					setGroupImportMissing(missing);
					setGroupImportMissingId(typeof data.group?.id === "string" ? data.group.id : (parsed?.id ?? null));
					setGroupImportJson("");
					await afterSave(data.state);
				} catch (error) {
					setGroupImportNote({ text: formatToolGovern(t("toolGovernGroupImportInvalid"), [["error", (error && error.message) || "?"]]), level: "error" });
				} finally { setGroupImportBusy(false); }
			};
			const goToMarket = (item) => {
				const query = typeof item?.query === "string" && item.query !== "" ? item.query : (item?.packageName || item?.name || "");
				if (query === "") return;
				let jumped = false;
				try {
					if (typeof window !== "undefined" && typeof window.dispatchEvent === "function" && typeof CustomEvent === "function") {
						window.dispatchEvent(new CustomEvent("pc-market-jump", { detail: { query } }));
						jumped = true;
					}
				} catch { jumped = false; }
				let called = false;
				if (typeof onMarketJump === "function") {
					try { onMarketJump(query); called = true; } catch { called = false; }
				}
				if (!jumped && !called) {
					setGroupInstallNote({ text: formatToolGovern(t("toolGovernMarketFallback"), [["query", item?.packageName || query]]), level: null });
				}
			};
			const exportGroupShare = async (id) => {
				if (groupExportBusy) return;
				setGroupExportBusy(true);
				try {
					const data = await call("/plugin-console/tool-governance/group-export", { id });
					if (!data || data.ok !== true || !data.group) throw new Error((data && data.error) || "group-export failed");
					const text = typeof data.text === "string" && data.text !== "" ? data.text : JSON.stringify(data.group, null, 2);
					setGroupShareText(JSON.stringify(data.group, null, 2));
					let copied = false;
					try {
						if (globalThis.navigator?.clipboard && typeof globalThis.navigator.clipboard.writeText === "function") {
							await globalThis.navigator.clipboard.writeText(text);
							copied = true;
						}
					} catch { copied = false; }
					if (!copied && typeof copyToClipboard === "function") {
						try { copied = copyToClipboard(text) === true; } catch { copied = false; }
					}
					const memberCount = Array.isArray(data.group.members) ? data.group.members.length : 0;
					const pluginCount = Array.isArray(data.group.plugins) ? data.group.plugins.length : 0;
					setGroupShareNote({
						text: formatToolGovern(t("toolGovernGroupExportDone"), [["members", String(memberCount)], ["plugins", String(pluginCount)]]) + (copied ? t("toolGovernGroupExportCopied") : t("toolGovernGroupExportManual")),
						level: null,
					});
				} catch (error) {
					setGroupShareNote({ text: formatToolGovern(t("toolGovernGroupFailed"), [["error", (error && error.message) || "?"]]), level: "error" });
				} finally { setGroupExportBusy(false); }
			};
			const recheckGroup = async (id) => {
				if (groupRecheckBusy || typeof id !== "string" || id === "") return;
				setGroupRecheckBusy(true);
				try {
					const data = await call("/plugin-console/tool-governance/group-recheck", { id });
					if (!data || data.ok !== true) throw new Error((data && data.error) || "group-recheck failed");
					const missing = Array.isArray(data.missing) ? data.missing : [];
					await afterSave(data.state);
					if (id === groupImportMissingId || data.group?.id === groupImportMissingId) setGroupImportMissing(missing);
					setNote({ text: formatToolGovern(t("toolGovernGroupRecheckDone"), [["added", String(Array.isArray(data.added) ? data.added.length : 0)], ["missing", String(missing.length)]]), level: null });
				} catch (error) {
					setNote({ text: formatToolGovern(t("toolGovernGroupFailed"), [["error", (error && error.message) || "?"]]), level: "error" });
				} finally { setGroupRecheckBusy(false); }
			};
			// 只在用户 confirm 后启动一个后台安装任务；接口/任务失败立即如实报错，绝不自动重试或顺带装别的包。
			const installMissingPackage = async (item) => {
				if (groupInstallBusy) return;
				const pkg = typeof item?.packageName === "string" ? item.packageName.trim() : "";
				if (!CLIENT_NPM_PACKAGE_RE.test(pkg) || pkg.length > 214) {
					setGroupInstallNote({ text: t("toolGovernGroupInstallInvalid"), level: "error" });
					return;
				}
				let cancelled = false;
				try {
					if (typeof window !== "undefined" && typeof window.confirm === "function" && !window.confirm(formatToolGovern(t("toolGovernGroupInstallConfirm"), [["pkg", pkg]]))) cancelled = true;
				} catch { cancelled = true; }
				if (cancelled) {
					setGroupInstallNote({ text: t("toolGovernGroupInstallCancelled"), level: null });
					return;
				}
				setGroupInstallBusy(true);
				setGroupInstallNote({ text: formatToolGovern(t("toolGovernGroupInstallRunning"), [["pkg", pkg]]), level: null });
				try {
					const body = { packageName: pkg };
					if (typeof item.version === "string" && item.version !== "") body.version = item.version;
					if (typeof item.repo === "string" && item.repo.trim() !== "") body.repo = item.repo.trim();
					const started = await call("/plugin-console/install", body);
					if (!started || started.ok === false || typeof started.jobId !== "string" || started.jobId === "") throw new Error((started && started.error) || "install failed");
					const jobId = started.jobId;
					for (let attempt = 0; attempt < 600; attempt += 1) {
						const statusData = await call("/plugin-console/install-status", { jobId });
						if (!statusData || statusData.ok === false) throw new Error((statusData && statusData.error) || "install-status failed");
						const job = statusData.job && typeof statusData.job === "object" ? statusData.job : statusData;
						const status = String(job.status ?? "");
						if (status === "done" || status === "success" || status === "installed" || status === "completed") {
							setGroupInstallNote({ text: formatToolGovern(t("toolGovernGroupInstallDone"), [["pkg", pkg]]), level: null });
							try { await load(); } catch {}
							return;
						}
						if (status === "failed" || status === "error" || status === "cancelled") throw new Error(String(job.error || job.lastError || job.message || status));
						setGroupInstallNote({ text: formatToolGovern(t("toolGovernGroupInstallRunning"), [["pkg", job.stage ? pkg + " · " + job.stage : pkg]]), level: null });
						if (attempt < 599) await new Promise((resolve) => setTimeout(resolve, 500));
					}
					setGroupInstallNote({ text: formatToolGovern(t("toolGovernGroupInstallRunning"), [["pkg", pkg + " (jobId: " + jobId + ")"]]), level: null });
					return;
				} catch (error) {
					setGroupInstallNote({ text: formatToolGovern(t("toolGovernGroupInstallFailed"), [["pkg", pkg], ["error", (error && error.message) || "?"]]), level: "error" });
				} finally { setGroupInstallBusy(false); }
			};

			const save = async () => {
				if (busy) return;
				setBusy(true); setNote(null);
				try {
					const data = await call("/plugin-console/tool-governance/config", {
						enabled: state?.enabled !== false,
						maxActiveTools: Number(maxActive),
						maxSharedTools: Number(sharedMax),
						sharedDecayDays: Number(sharedDecay),
						hiddenTools: hidden.split("\n").map((x) => x.trim()).filter(Boolean),
						pinnedTools: pinned.split("\n").map((x) => x.trim()).filter(Boolean),
						optimizeDescriptions: optimize === true,
						modelNaming: { enabled: modelNamingEnabled === true, shareDescriptions: modelNamingDesc === true },
						capabilitySemantics: {
							...(state?.config?.capabilitySemantics ?? {}),
							autoGroup: autoGroup === true,
							smartSelection: smartSelection === true,
							stickySelection: stickySelection === true,
							planningMode,
							followHostPermission: followHost === true,
							maxReplans: Number(maxReplans),
							rolloutPercent: Number(rolloutPercent),
							autoRollback: autoRollback === true,
						},
					});
					await afterSave(data);
					setNote({ text: t("toolGovernSaved"), level: null });
				} catch (error) { setNote({ text: (error && error.message) || t("safetySwitchFailed"), level: "error" }); }
				finally { setBusy(false); }
			};
			const toggle = async () => {
				if (busy) return;
				setBusy(true); setNote(null);
				try {
					const data = await call("/plugin-console/tool-governance/config", { enabled: state?.enabled !== true });
					await afterSave(data);
					setNote({ text: data?.enabled === true ? t("toolGovernToggleOn") : t("toolGovernToggleOff"), level: null });
				} catch (error) { setNote({ text: (error && error.message) || t("safetySwitchFailed"), level: "error" }); }
				finally { setBusy(false); }
			};
			const saveComposites = async () => {
				if (compositeBusy || state === null) return;
				let composites;
				try { composites = JSON.parse(compositeJson); }
				catch { setNote({ text: t("toolGovernCompositeInvalid"), level: "error" }); return; }
				if (!Array.isArray(composites)) { setNote({ text: t("toolGovernCompositeInvalid"), level: "error" }); return; }
				setCompositeBusy(true); setNote(null);
				try {
					const data = await call("/plugin-console/tool-governance/config", { composites });
					const savedState = data?.state && typeof data.state === "object" ? data.state : data;
					if (savedState && typeof savedState === "object" && savedState.config !== undefined) {
						setState((prev) => ({ ...(prev ?? {}), ...savedState }));
						setCompositeJson(JSON.stringify(savedState.config.composites ?? composites, null, 2));
						if (sessionId && typeof savedState.enabled === "boolean") onState?.(savedState);
					}
					setNote({ text: t("toolGovernCompositeSaved"), level: null });
				} catch (error) { setNote({ text: (error && error.message) || t("safetySwitchFailed"), level: "error" }); }
				finally { setCompositeBusy(false); }
			};
			const suggestGroupName = async (targetKey, draftKey, label, members) => {
				if (namingBusyKey !== null || state === null) return;
				if (modelNamingEnabled !== true) { setNamingNote({ text: t("toolGovernNamingEnableHint"), level: "error" }); return; }
				const cleanMembers = (Array.isArray(members) ? members : []).filter((name) => typeof name === "string" && name !== "").slice(0, 50);
				if (cleanMembers.length === 0) return;
				setNamingBusyKey(targetKey); setNamingNote(null);
				try {
					const data = await call("/plugin-console/tool-governance/group-name-suggest", {
						targets: [{ key: String(targetKey).slice(0, 120), label: String(label ?? "").slice(0, 160), members: cleanMembers }],
						shareDescriptions: modelNamingDesc === true,
					});
					const key = String(targetKey).slice(0, 120);
					const item = (data?.suggestions ?? []).find((row) => row?.key === key) ?? data?.suggestions?.[0];
					if (data?.ok !== true || typeof item?.label !== "string") throw new Error(data?.error || t("toolGovernNamingFailed"));
					setGroupLabelDrafts((prev) => ({ ...prev, [draftKey]: item.label }));
					setNamingNote({ text: t("toolGovernNamingDone"), level: null });
				} catch (error) {
					setNamingNote({ text: (error && error.message) || t("toolGovernNamingFailed"), level: "error" });
				} finally { setNamingBusyKey(null); }
			};
			const requestPlan = async (apply, textOverride) => {
				if (planBusy) return;
				const text = typeof textOverride === "string" ? textOverride : taskText;
				setPlanBusy(true); setNote(null);
				try {
					const data = await call("/plugin-console/tool-governance/plan", { taskText: text, apply: apply === true });
					setPlan(data?.plan ?? null);
					if (apply === true && data?.state !== undefined) await afterSave(data.state);
					setNote({ text: data?.plan?.ok === true ? t("toolGovernPlanReady") : t("toolGovernPlanFailed"), level: data?.plan?.ok === true ? null : "error" });
				} catch (error) { setNote({ text: (error && error.message) || t("safetySwitchFailed"), level: "error" }); }
				finally { setPlanBusy(false); }
			};
			// 把当前 compat 会话就地升级为完整治理（只影响这一条会话）。
			const upgradeSession = async () => {
				const target = selectedAgent?.id ?? state?.selectedSessionId;
				if (!target || sessionBusy) return;
				// 记下面板当前选中的会话（prop）。await 之后若已切走，旧结果一律不再 load() / 写 note。
				const session = selectedId.current;
				setSessionBusy(true); setNote(null);
				try {
					await call("/plugin-console/tool-governance/session-mode", { sessionId: target, mode: "full" });
					if (selectedId.current !== session) return;
					await load();
					if (selectedId.current !== session) return;
					setNote({ text: t("toolGovernCompatUpgraded"), level: null });
				} catch (error) {
					if (selectedId.current !== session) return;
					setNote({ text: (error && error.message) || t("safetySwitchFailed"), level: "error" });
				} finally {
					setSessionBusy(false);
				}
			};
			// #36：显式按当前任务重新选择一次可见工具集（稳定模式下的唯一刷新入口，另有显式激活）。
			const reselectTools = async () => {
				const target = selectedAgent?.id ?? state?.selectedSessionId;
				if (!target || sessionBusy) return;
				const session = selectedId.current;
				setSessionBusy(true); setNote(null);
				try {
					await call("/plugin-console/tool-governance/reselect", { sessionId: target });
					if (selectedId.current !== session) return;
					await load();
					if (selectedId.current !== session) return;
					setNote({ text: t("toolGovernReselectDone"), level: null });
				} catch (error) {
					if (selectedId.current !== session) return;
					setNote({ text: formatToolGovern(t("toolGovernReselectFailed"), [["error", (error && error.message) || "?"]]), level: "error" });
				} finally { setSessionBusy(false); }
			};
			// 可见工具：复制 / 与上一次快照对比（localStorage 按会话保存，只读）。
			const copiedTimer = react.useRef(null);
			react.useEffect(() => () => clearTimeout(copiedTimer.current), []);
			const copyVisibleTools = () => {
				if (!inspected || !Array.isArray(inspected.activeTools)) return;
				if (copyToClipboard(inspected.activeTools.join("\n"))) {
					setToolsCopied(true);
					clearTimeout(copiedTimer.current);
					copiedTimer.current = setTimeout(() => setToolsCopied(false), 1500);
				}
			};
			const compareVisibleTools = () => {
				if (!inspected || !Array.isArray(inspected.activeTools)) return;
				const key = "pc-visible-tools:" + String(inspected.id ?? "none");
				let prev = null;
				try { prev = JSON.parse(localStorage.getItem(key) ?? "null"); } catch { prev = null; }
				const current = [...inspected.activeTools];
				const currentSet = new Set(current);
				const previousSet = new Set(Array.isArray(prev?.tools) ? prev.tools : []);
				try { localStorage.setItem(key, JSON.stringify({ at: Date.now(), tools: current })); } catch {}
				if (prev === null || !Array.isArray(prev.tools)) {
					setToolDiff({ first: true, added: [], removed: [], at: null });
					return;
				}
				setToolDiff({
					first: false,
					added: current.filter((name) => !previousSet.has(name)),
					removed: [...previousSet].filter((name) => !currentSet.has(name)),
					at: prev.at ?? null,
				});
			};
			// 强联动：把当前计划显式写成会话的 todo_write 清单。已有未完成项时要二次确认。
			const writePlanTodos = async () => {
				if (todoWriteBusy || plan === null || plan.ok !== true) return;
				const target = state?.selectedSessionId ?? null;
				if (!target) { setNote({ text: t("toolGovernTodosNoSession"), level: "error" }); return; }
				const session = selectedId.current;
				// 写清单前先转成人话动作（组名 → capability → 前缀动作词 + 工具名 → 第 N 步）。
				const steps = Array.isArray(plan.steps) ? plan.steps : (Array.isArray(plan.composite?.steps) ? plan.composite.steps : []);
				const groups = Array.isArray(plan.groups) ? plan.groups : [];
				const capabilities = Array.isArray(plan.capabilities) ? plan.capabilities : [];
				const items = steps.length > 0
					? steps.map((step, index) => ({ content: planStepText(plan, step, index, t).slice(0, 180), status: index === 0 ? "in_progress" : "pending" }))
					: groups.length > 0
						? groups.map((group, index) => ({ content: planStepText(plan, group, index, t).slice(0, 180), status: index === 0 ? "in_progress" : "pending" }))
						: capabilities.map((name, index) => ({ content: planStepText(plan, { capability: String(name) }, index, t).slice(0, 180), status: index === 0 ? "in_progress" : "pending" }));
				const todoItems = items.filter((item) => item.content.trim() !== "");
				if (todoItems.length === 0) { setNote({ text: t("toolGovernTodosEmpty"), level: "error" }); return; }
				const open = Array.isArray(state?.todos) ? state.todos.filter((item) => item?.status !== "completed") : [];
				if (open.length > 0 && todoWriteArmed !== true) {
					setTodoWriteArmed(true);
					setNote({ text: formatToolGovern(t("toolGovernTodosConfirm"), [["n", String(open.length)]]), level: null });
					return;
				}
				setTodoWriteBusy(true); setTodoWriteArmed(false);
				try {
					const data = await call("/plugin-console/tool-governance/todos", { sessionId: target, todos: todoItems });
					if (selectedId.current !== session) return;
					setNote({ text: formatToolGovern(t("toolGovernTodosWritten"), [["n", String(data?.count ?? todoItems.length)]]), level: null });
					await load();
				} catch (error) {
					if (selectedId.current !== session) return;
					setNote({ text: (error && error.message) || t("safetySwitchFailed"), level: "error" });
				} finally {
					setTodoWriteBusy(false);
				}
			};
			// 状态回写只做建议：用户点这一条时才把该条改成 completed，其余条目保持原状态。
			const markSuggestedTodoDone = async (index) => {
				if (todoWriteBusy) return;
				const target = state?.selectedSessionId ?? null;
				const source = Array.isArray(state?.todos) ? state.todos : [];
				const entry = Number.isInteger(index) ? source[index] : null;
				if (!target || entry === null || entry?.status === "completed") return;
				const session = selectedId.current;
				const todos = source.map((item, itemIndex) => ({
					content: String(item?.content ?? "").slice(0, 200),
					status: itemIndex === index ? "completed" : item?.status === "completed" ? "completed" : item?.status === "in_progress" ? "in_progress" : "pending",
				})).filter((item) => item.content !== "");
				if (todos.length === 0) return;
				setTodoWriteBusy(true); setNote(null);
				try {
					await call("/plugin-console/tool-governance/todos", { sessionId: target, todos });
					if (selectedId.current !== session) return;
					setNote({ text: formatToolGovern(t("toolGovernTodoMarked"), [["n", String(index + 1)]]), level: null });
					await load();
				} catch (error) {
					if (selectedId.current !== session) return;
					setNote({ text: (error && error.message) || t("safetySwitchFailed"), level: "error" });
				} finally { setTodoWriteBusy(false); }
			};
			const memberEditor = (group) => {
				const config = (state?.config?.capabilityGroups ?? []).find((item) => item.id === group.id);
				if (!config) return null;
				const edit = memberEdit?.id === group.id ? memberEdit : null;
				if (!edit) return el("button", {
					type: "button", className: styles.toggle, disabled: groupBusy || memberEdit !== null,
					"data-edit-members": group.id, onClick: () => setMemberEdit({ id: group.id, names: config.members, initial: config.members, search: "" }),
				}, t("toolGovernMembers"));
				const choices = new Map(config.members.map((name) => [name, ""]));
				for (const tool of schemaReport?.items ?? []) choices.set(tool.name, tool.originalDescription ?? "");
				const filter = edit.search.trim().toLowerCase();
				return el("div", { style: { flexBasis: "100%", display: "grid", gap: "8px" } },
					el("input", { type: "search", className: styles.noteInput, placeholder: t("toolGovernFilter"), value: edit.search,
						onChange: (event) => setMemberEdit({ ...edit, search: event.target.value }) }),
					el("div", { style: { maxHeight: "210px", overflowY: "auto" } },
						...[...choices].filter(([name, desc]) => (name + " " + desc).toLowerCase().includes(filter)).map(([name, desc]) => {
							const checked = edit.names.includes(name);
							return el("label", { key: name, title: desc, style: { display: "flex", gap: "8px", padding: "4px", overflowWrap: "anywhere" } },
								el("input", { type: "checkbox", checked, "data-member-tool": name, disabled: groupBusy || (!checked && edit.names.length >= 50),
									onChange: () => setMemberEdit({ ...edit, names: checked ? edit.names.filter((n) => n !== name) : [...edit.names, name] }) }), name);
						})),
					el("div", { className: styles.pillRow },
						el("span", { className: styles.tag }, edit.names.length + " / 50"),
						el("button", { type: "button", className: styles.toggle, disabled: groupBusy || !edit.names.length, onClick: () => renameCustomGroup(group, edit) }, t("toolGovernMemberSave")),
						el("button", { type: "button", className: styles.toggle, disabled: groupBusy, onClick: () => setMemberEdit(null) }, t("toolGovernCancel"))));
			};
			const status = state?.status === "running" && state?.error ? "error" : (state?.status ?? "loading");
			const statusText = status === "running" ? t("toolGovernRunning")
				: status === "waiting" ? t("toolGovernWaiting")
					: status === "disabled" ? t("toolGovernDisabled")
					: status === "unsupported" ? t("toolGovernUnsupported")
						: status === "conflict" ? formatToolGovern(t("toolGovernConflict"), [["names", (state?.conflicts ?? []).join(", ")]])
							: status === "error" ? formatToolGovern(t("toolGovernError"), [["error", state?.error ?? "unknown"]])
								: status;
			const summary = state?.summary ?? {};
			const capabilityGroups = state?.capabilityGroups ?? [];
			const sourceOf = (name) => {
				const text = String(name ?? "");
				const mcp = /^mcp__([\w-]+?)__/i.exec(text);
				if (mcp) return mcp[1];
				return ["plugin_console", "connection", "hw"].find((prefix) => text.startsWith(prefix + "_")) ?? t("toolGovernLocal");
			};
			// 旧数据 / 手写导入里 members 可能混着字符串或 null：只取真正的字符串名字，别让 sourceOf(m.name) 把整个面板炸掉。
			const memberNamesOf = (group) => (Array.isArray(group?.members) ? group.members : [])
				.map((member) => typeof member === "string" ? member : member !== null && typeof member === "object" && typeof member.name === "string" ? member.name : "")
				.filter((name) => name !== "");
			const missingActionRow = (item, keyPrefix) => el("div", { key: keyPrefix + "-missing-" + item.name, style: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px", fontSize: "12px" } },
				el("span", { style: { flex: "1 1 180px", wordBreak: "break-all" } }, item.name + (item.packageName ? "（" + item.packageName + "）" : "")),
				item.source ? el("span", { className: styles.tag, "data-missing-source": item.source }, item.source) : null,
				el("button", { type: "button", className: styles.toggle, "data-market-jump": item.query, onClick: () => goToMarket(item) }, t("toolGovernGroupGoMarket")),
				item.packageName && CLIENT_NPM_PACKAGE_RE.test(item.packageName)
					? el("button", { type: "button", className: styles.toggle, disabled: groupInstallBusy, "data-install-missing": item.packageName, onClick: () => installMissingPackage(item) }, t("toolGovernGroupInstallBtn"))
					: null);
			const filtered = capabilityGroups.filter((group) => groupFocus ? group.id === groupFocus : [group.label, group.id, ...memberNamesOf(group).flatMap((name) => [name, sourceOf(name)])]
				.join(" ").toLowerCase().includes(groupFilter.trim().toLowerCase()));
			const selectedAgent = (state?.agents ?? []).find((agent) => agent?.selected === true);
			// 模式只认当前选中的会话：别的旧会话还是 compat，不能把这一条也显示成兼容。
			const selectedMode = selectedAgent?.mode
				?? (selectedAgent?.legacySession === true ? "compat" : null)
				?? (state?.mode === "compat" || state?.mode === "full" ? state.mode : null);
			const agentModes = new Set();
			if (state?.enabled === true && (selectedMode === "compat" || selectedMode === "full")) agentModes.add(selectedMode);
			const showCompatMode = selectedMode === "compat";
			const schemaSummary = schemaReport?.summary ?? {};
			const availableTotal = selectedAgent?.availableCount ?? state?.catalogCount ?? 0;
			// Traverse only descendants of the current session. The inspector never retargets writes.
			const byParent = new Map();
			for (const agent of state?.agents ?? []) {
				if (!agent.parentSessionId || !agent.id) continue;
				if (!byParent.has(agent.parentSessionId)) byParent.set(agent.parentSessionId, []);
				byParent.get(agent.parentSessionId).push(agent);
			}
			const descendants = [];
			const ids = new Set([selectedAgent?.id]);
			const collect = (id) => {
				for (const child of byParent.get(id) ?? []) {
					if (ids.has(child.id)) continue;
					ids.add(child.id);
					descendants.push(child);
				}
			};
			collect(selectedAgent?.id);
			for (const child of descendants) collect(child.id);
			const inspected = descendants.find((agent) => agent.id === inspectId) ?? selectedAgent;
			const viewingChild = inspected !== selectedAgent;
			const activeToolGroups = inspected === undefined ? [] : groupVisibleTools(inspected.activeTools);
			const inspect = (id) => {
				setInspectId(id || null);
				setToolsCopied(false);
				setToolDiff(null);
				setToolGroupOpen({});
				setActiveToolsOpen(true);
			};
			react.useEffect(() => {
				if (inspectId && !viewingChild) inspect(null);
			}, [inspectId, viewingChild]);
			const sessionTodos = Array.isArray(state?.todos) ? state.todos : [];
			const openTodos = sessionTodos.filter((item) => item?.status !== "completed");
			const doneTodos = sessionTodos.filter((item) => item?.status === "completed");
			const todoActiveCount = openTodos.filter((item) => item?.status === "in_progress").length;
			const todoPendingCount = openTodos.length - todoActiveCount;
			const shownTodos = showDoneTodos === true ? [...openTodos, ...doneTodos] : openTodos;
			// 建议只挂在被建议的那一条上（index 按会话清单原顺序）；状态永远是 null 安全。
			const todoSuggestion = selectedAgent?.todoSuggestion ?? null;
			const suggestedTodo = todoSuggestion !== null && Number.isInteger(todoSuggestion.index) ? sessionTodos[todoSuggestion.index] ?? null : null;
			const usage = state?.schemaUsage;
			const currentBytes = usage?.visibleBytes ?? (sessionId ? null : summary.lastSchemaBytes);
			const schemaAllItems = (schemaReport?.items ?? []).filter((item) => (item.issues ?? []).length > 0);
			const schemaItems = schemaAll === true ? schemaAllItems : schemaAllItems.slice(0, 8);
			const proposals = state?.groupProposals ?? [];
			const shownProposals = proposalOpen === true ? proposals : proposals.slice(0, 3);
			// 「全部采纳（N 条）」永远按全部 new/merge 建议算（与默认只显示 3 条无关），计数 / 禁用 / 覆盖同一口径。
			const adoptableProposals = proposals.filter((item) => item?.kind === "new" || item?.kind === "merge");
			const sharedPool = state?.sharedPool ?? [];
			const sharedCandidates = state?.sharedCandidates ?? [];
			const originKeyOf = (group) => group.kind === 'taxonomy' ? "toolGovernOriginTaxonomy"
				: group.kind === 'auto' ? "toolGovernOriginAuto"
					: group.kind === 'observed' ? "toolGovernOriginObserved"
						: group.origin === 'proposal' ? "toolGovernOriginProposal"
							: group.origin === 'import' ? "toolGovernOriginImport"
								: "toolGovernOriginCustom";
			// observed 组的 evidence 是 { support, traces } 对象：字符串依据照旧显示；对象缺字段时不崩、不瞎猜。
			const evidenceNodeOf = (group) => {
				const evidence = group?.evidence;
				if (typeof evidence === "string" && evidence !== "") {
					return el("p", { className: styles.note, "data-group-evidence": "text" }, t("toolGovernOriginEvidence") + "：" + evidence);
				}
				if (evidence === null || typeof evidence !== "object" || Array.isArray(evidence)) return null;
				const numberOrNull = (value) => typeof value === "number" && Number.isFinite(value) ? value : null;
				const support = numberOrNull(evidence.support);
				const traces = numberOrNull(evidence.traces);
				if (support === null && traces === null) return null;
				return el("p", { className: styles.note, "data-group-evidence": "observed" }, t("toolGovernOriginEvidence") + "：" + formatToolGovern(t("toolGovernOriginEvidenceObserved"), [["support", String(support ?? "—")], ["traces", String(traces ?? "—")]]));
			};
			const enabled = state?.enabled === true;
			const effectiveMode = selectedAgent?.planningMode
				?? (sessionId ? null : (state?.agents ?? []).find((agent) => typeof agent?.planningMode === "string")?.planningMode)
				?? (typeof state?.effectivePlanningMode === "string" ? state.effectivePlanningMode : null);
			const effectiveModeLabel = effectiveMode === "auto-read" ? t("toolGovernModeTagAutoRead")
				: effectiveMode === "auto-safe" ? t("toolGovernModeTagAutoSafe")
					: effectiveMode === "suggest" ? t("toolGovernModeTagSuggest") : t("toolGovernModeTagUnknown");
			const planSteps = plan?.composite?.steps ?? [];
			const pages = [
				["overview", t("toolGovernNavOverview")], ["tools", t("toolGovernNavTools")],
				["groups", t("toolGovernNavGroups")], ["planning", t("toolGovernNavPlanning")], ["advanced", t("toolGovernNavAdvanced")],
			];
			const panel = (key, ...children) => el("section", {
				"data-gov-page": key, hidden: page !== key, "aria-label": pages.find(([id]) => id === key)[1],
			}, ...children);
			const help = (key) => el("span", { className: styles.help, title: t(key), "aria-label": t(key) }, "?");
			const fold = ({ key, title, tag = undefined, desc = undefined, open, setOpen, body, headProps = undefined }) => el("div", { key: key, className: styles.acc },
				el("button", {
					type: "button",
					className: styles.accHead,
					"data-fold": key,
					...(headProps ?? {}),
					"aria-expanded": open === true ? "true" : "false",
					onClick: () => setOpen((v) => !v),
				},
					el("span", { style: { transform: open === true ? "rotate(90deg)" : "none", transition: "transform .2s", display: "inline-block" } }, "▸"),
					el("span", { className: styles.name }, title),
					tag === undefined || tag === null ? null : el("span", { className: styles.tag }, tag)),
				open === true ? el("div", { className: styles.accBody }, desc === undefined || desc === null ? null : el("p", { className: styles.hint }, desc), body) : null);
			// 无状态时不展示错误的“已停用”，也不让默认表单覆盖真实设置。
			if (state === null) return el("div", { className: styles.section + " pc_govern", "aria-busy": loadError === null },
				loadError === null ? el("p", { role: "status", className: styles.note }, t("toolGovernLoading"))
					: el("div", { className: styles.rowTop },
						el("p", { role: "alert", className: styles.message, "data-error": "true" }, loadError),
						el("button", { type: "button", className: styles.toggle, onClick: load }, t("retry"))));
			return el("div", { className: styles.section + " pc_govern" },
				el("div", { className: styles.govHead },
					el("div", { style: { flex: 1, minWidth: 0 } },
						el("h3", { className: styles.govTitle }, t("toolGovernHeading")),
						el("p", { className: styles.govSub }, t("toolGovernHeadingSub"))),
					el("span", { className: styles.tag }, t("toolGovernLabel")),
					state?.selectedSessionId === null || state?.selectedSessionId === undefined
						? null
						: el("span", { className: styles.tag, "data-session-tag": "true" }, formatToolGovern(t("toolGovernSessionTag"), [["id", String(state.selectedSessionId).replace(/^session-/u, "").slice(0, 8)]]))),
				el("nav", { className: "pc_nav", "aria-label": t("toolGovernHeading") },
					...pages.map(([id, label]) => el("button", {
						key: id, type: "button", "data-gov-nav": id, "aria-pressed": page === id,
						onClick: () => {
							setPage(id);
							if (id === "tools") setActiveToolsOpen(true);
							if (id === "advanced") setAdvancedOpen(true);
						},
					}, label, id === "groups" && proposals.length ? el("b", { "aria-label": t("toolGovernNavProposals") }, " ", proposals.length) : null))),
				note === null ? null : el("p", { role: "status", className: styles.message, "data-error": note.level === "error" ? "true" : undefined }, note.text),
				panel("overview",
				el("div", { className: styles.card, "data-tool-govern-status": status },
					el("label", {
						className: styles.cardHead,
						"data-tool-govern-toggle-row": "true",
						"data-tool-govern-state": enabled ? "on" : "off",
						style: { cursor: "pointer" },
					},
						el("button", {
							type: "button",
							className: styles.pcSwitch,
							"data-tool-govern-toggle": "true",
							"data-enabled": enabled ? "true" : "false",
							"data-on": enabled ? "true" : "false",
							"aria-label": t("toolGovernEnableLabel"),
							role: "switch",
							"aria-checked": enabled,
							disabled: busy || state === null,
							onClick: toggle,
						}, el("span", { className: styles.pcSwitchKnob })),
						el("span", { className: styles.cardTitle }, t("toolGovernEnableLabel")),
						help("toolGovernStatusHelp"),
						el("span", { className: styles.tag, "data-enabled": String(enabled && status === "running") }, enabled ? statusText : t("toolGovernDisabled")),
						...["compat", "full"].filter((mode) => agentModes.has(mode)).map((mode) => el("span", {
							key: "tool-govern-mode-" + mode,
							className: styles.tag,
							"data-tool-govern-mode": mode,
						}, t(mode === "compat" ? "toolGovernModeCompat" : "toolGovernModeFull")))),
					!enabled
						? el("p", { className: styles.hint }, t("toolGovernDisabledHint"))
						: status === "running" && !state?.error
							? null
							: el("p", { className: styles.hint }, statusText + (state?.error && status !== "error" && status !== "conflict" ? " · " + state.error : "")),
					(selectedAgent?.capEnforced ?? state?.capEnforced) === false ? el("p", { className: styles.message, "data-warn": "true" }, t("toolGovernCapWarning")) : null,
					showCompatMode
						? el("div", { className: styles.rowTop, "data-tool-govern-legacy": "true", "data-tool-govern-compat": "true" },
							el("span", { className: styles.message, "data-warn": "true", style: { flex: 1 } }, t("toolGovernCompatHint")),
							selectedAgent?.legacySession === true
								? el("button", { type: "button", className: styles.toggle, disabled: sessionBusy, "data-session-upgrade": "true", onClick: upgradeSession }, t("toolGovernCompatUpgrade"))
								: null)
						: null,
					selectedAgent?.bypassed === true
						? el("p", { className: styles.note }, formatToolGovern(t("toolGovernBypassed"), [
							["n", String((selectedAgent?.catalogCount ?? state.catalogCount ?? 0))],
							["min", String(state.config?.minCatalogTools ?? 10)],
						]))
						: null,
					state?.descriptionOverridesCodeModeUnsupported === true ? el("p", { className: styles.message, "data-warn": "true" }, t("toolGovernCodeModeOverrideWarning")) : null,
					...(state?.warnings ?? []).map((warning, index) => el("p", { key: "warning-" + index, className: styles.message, "data-warn": "true" }, warning))),
				el("div", { className: styles.statGrid },
					el("div", { className: styles.stat },
						el("span", { className: styles.statValue }, sessionId && !selectedAgent ? "—" : String(selectedAgent?.activeCount ?? summary.lastActiveCount ?? 0) + " / " + String(availableTotal)),
						el("span", { className: styles.statLabel }, t("toolGovernStatActive")),
						el("span", { className: styles.note }, formatToolGovern(t("toolGovernStatActiveHint"), [["catalog", String(state?.catalogCount ?? 0)]]))),
					el("div", { className: styles.stat },
						el("span", { className: styles.statValue }, currentBytes == null ? "—" : String(currentBytes) + " B"),
						el("span", { className: styles.statLabel }, t("toolGovernStatSchema")),
						el("span", { className: styles.note }, usage ? formatToolGovern(t("toolGovernStatReduction"), [["bytes", usage.fullBytes], ["pct", usage.reduction]]) : t("toolGovernStatSchemaHint")),
						usage ? el("progress", { max: 100, value: usage.reduction, "aria-label": t("toolGovernStatSchema"), style: { width: "100%", height: "5px", accentColor: "var(--gov-accent)" } }) : null),
					el("div", { className: styles.stat },
						el("span", { className: styles.statValue }, String(summary.failedCalls ?? 0)),
						el("span", { className: styles.statLabel }, t("toolGovernStatFailed")),
						el("span", { className: styles.note }, formatToolGovern(t("toolGovernStatFailedHint"), [["total", String(summary.toolCalls ?? 0)]]))),
					el("div", { className: styles.stat, "data-host-permission": String(state?.hostPermission ?? "unknown") },
						el("span", { className: styles.statValue }, t(state?.hostPermission === "read-only" ? "toolGovernPermReadOnly" : state?.hostPermission === "workspace" ? "toolGovernPermWorkspace" : state?.hostPermission === "full" ? "toolGovernPermFull" : "toolGovernPermUnknown")),
						el("span", { className: styles.statLabel }, t("toolGovernPermTitle")),
						el("span", { className: styles.note }, [state?.hostApproval === "never" ? t("toolGovernApprovalNever") : state?.hostApproval ? t("toolGovernApprovalAsk") : "", state?.hostPreset ? String(state.hostPreset) : ""].filter(Boolean).join(" · ") || t("toolGovernPermHint"))))),
				panel("tools",
				el("div", { className: styles.card },
					el("div", { className: styles.cardHead },
						el("span", { className: styles.cardTitle }, t("toolGovernNavInspect")),
						el("button", { type: "button", className: styles.toggle, "data-agent-refresh": "true", onClick: () => load({ inspectOnly: true }) }, t("toolGovernNavRefresh"))),
					descendants.length ? el("select", {
						className: styles.noteInput, "data-agent-inspector": "true", "aria-label": t("toolGovernNavInspect"),
						value: viewingChild ? inspected.id : "", onChange: (event) => inspect(event.target.value),
					}, el("option", { value: "" }, t("toolGovernNavMain") + " · " + selectedAgent.id),
					...descendants.map((child) => el("option", { key: child.id, value: child.id }, t("toolGovernNavChild") + " · " + child.id + " (" + child.parentSessionId + ")"))) : null,
					!viewingChild ? null : el("div", { "data-agent-detail": inspected.id },
						el("p", { className: styles.hint }, t("toolGovernNavReadOnly")),
						el("div", { className: styles.pillRow },
							el("span", { className: styles.tag }, t("toolGovernPermTitle") + " · " + t(inspected.hostPermission === "read-only" ? "toolGovernPermReadOnly" : inspected.hostPermission === "workspace" ? "toolGovernPermWorkspace" : inspected.hostPermission === "full" ? "toolGovernPermFull" : "toolGovernPermUnknown")),
							el("span", { className: styles.tag }, t(inspected.mode === "compat" ? "toolGovernModeCompat" : "toolGovernModeFull")),
							el("span", { className: styles.tag }, t("toolGovernNavScope") + " · " + String(inspected.scopeOwnedCount ?? 0))),
						inspected.capEnforced === false ? el("p", { className: styles.message, "data-warn": "true" }, t("toolGovernCapWarning")) : null)),
				viewingChild ? null :
				el("div", { style: { display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" } },
					el("button", {
						type: "button",
						className: styles.toggle,
						"data-tool-reselect": "true",
						disabled: sessionBusy || !(state?.selectedSessionId),
						title: t("toolGovernStickyHint"),
						onClick: () => reselectTools(),
					}, t("toolGovernReselect")),
					(selectedAgent?.exposureChanges ?? 0) >= 3
						? el("span", { className: styles.message, "data-warn": "true", "data-exposure-warning": "true" }, formatToolGovern(t("toolGovernExposureWarning"), [["n", String(selectedAgent.exposureChanges)]]))
						: null),
				inspected === undefined || !Array.isArray(inspected.activeTools) || inspected.activeTools.length === 0
					? el("p", { className: styles.note }, t("toolGovernNavNoTools"))
					: fold({
						key: "active-tools",
						title: (viewingChild ? t("toolGovernNavChild") : t("toolGovernActiveTitle")) + " (" + String(inspected.activeTools.length) + ")",
						open: activeToolsOpen,
						setOpen: setActiveToolsOpen,
						body: el("div", { style: { display: "flex", flexDirection: "column", gap: "6px" } },
							el("div", { className: styles.pillRow },
								el("button", { type: "button", className: styles.toggle, onClick: copyVisibleTools }, toolsCopied ? t("toolGovernActiveCopied") : t("toolGovernActiveCopy")),
								el("button", { type: "button", className: styles.toggle, onClick: compareVisibleTools }, t("toolGovernActiveCompare")),
								toolDiff === null ? null : el("span", { className: styles.note }, toolDiff.first === true ? t("toolGovernActiveNoPrev") : formatToolGovern(t("toolGovernActiveDiff"), [["added", String(toolDiff.added.length)], ["removed", String(toolDiff.removed.length)]]))),
							toolDiff === null || toolDiff.first === true
								? null
								: el("div", { style: { display: "flex", flexWrap: "wrap", gap: "4px" } },
									...toolDiff.added.map((name) => el("span", { key: "add-" + name, className: styles.tag, "data-diff": "added", style: { color: "var(--gov-accent)" } }, "+ " + name)),
									...toolDiff.removed.map((name) => el("span", { key: "rm-" + name, className: styles.tag, "data-diff": "removed", style: { opacity: 0.6, textDecoration: "line-through" } }, "- " + name))),
							...activeToolGroups.map((group) => {
								const expanded = toolGroupOpen[group.id] === true;
								const shown = expanded ? group.items : group.items.slice(0, 6);
								return el("div", { key: group.id, style: { display: "flex", flexDirection: "column", gap: "3px" } },
									el("div", { className: styles.rowTop },
										el("span", { className: styles.statLabel }, t(group.labelKey) + " (" + String(group.items.length) + ")"),
										group.items.length > 6
											? el("button", { type: "button", className: styles.toggle, "data-tool-group": group.id, onClick: () => setToolGroupOpen((prev) => ({ ...prev, [group.id]: !expanded })) }, expanded ? t("toolGovernGroupLess") : formatToolGovern(t("toolGovernGroupMore"), [["n", String(group.items.length - 6)]]))
											: null),
									el("div", { style: { display: "flex", flexWrap: "wrap", gap: "4px" } },
										...shown.map((name) => el("span", { key: name, className: styles.tag, title: t("toolGovernActiveHint"), "data-active-tool": name }, String(name)))));
							})),
					}),
				fold({
					key: "schema",
					title: t("toolGovernSchemaTitle"),
					tag: String(schemaSummary.toolsWithIssues ?? 0),
					open: schemaOpen,
					setOpen: setSchemaOpen,
					headProps: { "data-schema-fold": "true" },
					body: [
						el("p", { className: styles.hint }, formatToolGovern(t("toolGovernSchemaSummary"), [
							["tools", String(schemaSummary.tools ?? 0)],
							["withIssues", String(schemaSummary.toolsWithIssues ?? 0)],
							["high", String(schemaSummary.highIssues ?? 0)],
							["bytes", String(schemaSummary.totalSchemaBytes ?? 0)],
						])),
						schemaItems.length === 0 ? el("p", { className: styles.note }, t("toolGovernSchemaEmpty")) : null,
						...schemaItems.map((item) => el("div", { key: item.name, className: styles.groupCard },
							el("div", { className: styles.cardHead },
								el("span", { className: styles.nameWrap, title: item.name }, item.name),
								el("span", { className: styles.tag }, String(item.issues.length))),
							el("p", { className: styles.note }, t("toolGovernSchemaIssues") + "：" + item.issues.map((issue) => issue.message).join("；")),
							el("textarea", {
								className: styles.noteInput,
								rows: 2,
								value: schemaDrafts[item.name] ?? "",
								onChange: (event) => setSchemaDrafts((prev) => ({ ...prev, [item.name]: event.target.value })),
							}),
							el("button", { type: "button", className: styles.toggle, disabled: schemaBusy || state === null, onClick: () => applyDescription(item.name) }, t("toolGovernSchemaApply")))),
						schemaAllItems.length > 8
							? el("button", {
								type: "button",
								className: styles.toggle,
								style: { padding: "1px 8px", fontSize: "11px" },
								"data-schema-expand": "true",
								onClick: () => setSchemaAll((v) => !v),
							}, schemaAll === true ? t("toolGovernGroupCollapse") : t("toolGovernGroupShowAll"))
							: null,
					],
				})),
				panel("planning",
				el("div", { className: styles.card },
					el("div", { className: styles.cardHead },
						el("span", { className: styles.cardTitle }, t("toolGovernTryTitle")),
						el("span", { className: styles.tag, "data-plan-mode": followHost === true ? "follow-host" : planningMode }, followHost === true ? t("toolGovernModeTagFollow") : t(planningMode === "auto-read" ? "toolGovernModeTagAutoRead" : planningMode === "auto-safe" ? "toolGovernModeTagAutoSafe" : "toolGovernModeTagSuggest")),
						plan?.templateId ? el("span", { className: styles.tag }, plan.templateId) : null),
					el("p", { className: styles.hint }, t("toolGovernTryDesc")),
					el("details", { className: styles.note }, el("summary", { style: { cursor: "pointer" } }, t("toolGovernApiModeTitle")), t("toolGovernTryAgent")),
					el("textarea", {
						className: styles.noteInput,
						rows: 2,
						value: taskText,
						placeholder: t("toolGovernPlanPlaceholder"),
						"data-plan-input": "true", disabled: planBusy,
						onChange: (event) => { setTaskText(event.target.value); setPlan(null); },
					}),
					sessionTodos.length > 0
						? el("div", { "data-plan-todos": "true", style: { display: "flex", flexDirection: "column", gap: "4px", marginTop: "2px" } },
							el("div", { className: styles.rowTop },
								el("span", { className: styles.statLabel }, t("toolGovernTodosTitle") + " · " + formatToolGovern(t("toolGovernTodosOpen"), [["active", String(todoActiveCount)], ["pending", String(todoPendingCount)]])),
								el("button", {
									type: "button",
									className: styles.toggle,
									title: t("toolGovernTodosHint"),
									onClick: () => {
										const source = openTodos.length > 0 ? openTodos : sessionTodos;
										setPlan(null);
										setTaskText(source.map((item) => String(item?.content ?? "")).filter(Boolean).join("；"));
									},
								}, t("toolGovernTodosUse")),
								doneTodos.length > 0
									? el("button", { type: "button", className: styles.toggle, "data-todo-done-toggle": "true", onClick: () => setShowDoneTodos((value) => value !== true) }, showDoneTodos === true ? t("toolGovernTodosHideDone") : formatToolGovern(t("toolGovernTodosDone"), [["n", String(doneTodos.length)]]))
									: null),
							...shownTodos.slice(0, 12).map((item, index) => el("div", {
								key: "todo-" + index,
								className: styles.rowTop,
								"data-todo-status": String(item?.status ?? "pending"),
								style: { opacity: item?.status === "completed" ? 0.55 : 1, gap: "6px" },
							},
								el("span", { className: styles.note, style: { margin: 0, flex: 1 } },
									String(index + 1) + ". " + (item?.status === "completed" ? "✓ " : item?.status === "in_progress" ? "▶ " : "○ ") + String(item?.content ?? "")),
								item?.status === "completed" ? null : el("button", {
									type: "button",
									className: styles.toggle,
									disabled: planBusy,
									"data-todo-plan": String(item?.content ?? ""),
									onClick: () => {
										const text = String(item?.content ?? "");
										if (text === "") return;
										setPlan(null);
										setTaskText(text);
										requestPlan(false, text);
									},
								}, t("toolGovernTodoPlan")),
								item === suggestedTodo ? el("button", {
									type: "button",
									className: styles.toggle,
									disabled: todoWriteBusy,
									title: formatToolGovern(t("toolGovernTodoSuggestHint"), [["tool", String(todoSuggestion?.tool ?? "")]]),
									"data-todo-suggest-done": String(todoSuggestion?.index ?? ""),
									onClick: () => markSuggestedTodoDone(todoSuggestion?.index),
								}, t("toolGovernTodoSuggest")) : null)))
						: null,
					el("div", { className: styles.pillRow },
						el("button", { type: "button", className: styles.toggle, disabled: planBusy || taskText.trim() === "", onClick: () => requestPlan(false) }, t("toolGovernPlanPreview")),
						el("button", { type: "button", className: styles.toggle, disabled: planBusy, onClick: () => { setPlan(null); setTaskText(t("toolGovernPlanPlaceholder").replace(/^(?:例如：|e[.]g[.] )/u, "")); } }, t("toolGovernExample")),
						plan !== null && plan.ok === true
							? el("button", { type: "button", className: styles.toggle, disabled: planBusy, onClick: () => requestPlan(true), "data-plan-apply": "true" }, t("toolGovernPlanApply"))
							: null,
						plan !== null && plan.ok === true && typeof state?.selectedSessionId === "string"
							? el("button", { type: "button", className: styles.toggle, disabled: todoWriteBusy, "data-plan-write-todos": "true", onClick: writePlanTodos }, todoWriteBusy ? "…" : t(todoWriteArmed ? "toolGovernTodosConfirmBtn" : "toolGovernTodosWrite"))
							: null),
					plan === null ? null : el("div", { style: { display: "flex", flexDirection: "column", gap: "6px", marginTop: "4px" } },
						el("p", { className: plan.ok === true ? styles.hint : styles.message, "data-warn": plan.ok === true ? undefined : "true" }, plan.ok === true ? t("toolGovernPlanReady") : t("toolGovernPlanFailed")),
						(plan.groups ?? []).length > 0 ? el("p", { className: styles.note }, t("toolGovernPlanGroups") + "：" + plan.groups.map((group) => group.label).join(" · ")) : null,
						(plan.capabilities ?? []).length > 0 ? el("p", { className: styles.note }, t("toolGovernPlanCapabilities") + "：" + plan.capabilities.join(" · ")) : null,
						planSteps.length === 0 ? null : el("div", { className: styles.stepList },
							el("span", { className: styles.statLabel }, t("toolGovernPlanSteps")),
							...planSteps.map((step, index) => el("div", { key: "step-" + (step.id ?? index), className: styles.step },
								el("div", { className: styles.stepTop },
									el("span", { className: styles.tag }, String(index + 1)),
									el("span", { className: styles.nameWrap, title: step.tool ?? "" }, step.tool ?? "?"),
									step.capability === undefined ? null : el("span", { className: styles.tag }, step.capability)),
								(step.requires ?? []).length === 0 ? null : el("p", { className: styles.note }, t("toolGovernPlanStepRequires") + "：" + step.requires.join(" · "))))),
						...((plan.compatibility?.issues ?? []).map((issue) => el("p", { key: "issue-" + issue, className: styles.message, "data-warn": "true" }, issue))),
						...((plan.compatibility?.warnings ?? []).map((warning) => el("p", { key: "warning-" + warning, className: styles.note }, warning))),
						plan.composite === null || plan.composite === undefined ? null : fold({
							key: "plan-json",
							title: t("toolGovernPlanJson"),
							open: planJsonOpen,
							setOpen: setPlanJsonOpen,
							body: el("textarea", { className: styles.noteInput, rows: 8, readOnly: true, value: JSON.stringify(plan.composite, null, 2) }),
						}))),
				),
				panel("groups",
				el("div", { className: styles.card, "data-reflection": "true" },
					el("span", { className: styles.cardTitle }, t("toolGovernGroupProposalsTitle")),
					proposals.length === 0 ? el("p", { className: styles.note }, t("toolGovernNavNoProposals")) : el("div", { style: { display: "flex", flexDirection: "column", gap: "4px" } },

								el("div", { style: { display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" } },
									el("button", {
										type: "button",
										className: styles.toggle,
										"data-group-adopt-all": "true",
										"data-adoptable-count": String(adoptableProposals.length),
										disabled: groupBusy || adoptableProposals.length === 0,
										onClick: () => adoptAllProposals(),
									}, formatToolGovern(t("toolGovernGroupAdoptAll"), [["n", String(adoptableProposals.length)]])),
									groupAdoptNote === null ? null : el("span", { className: styles.note, "data-group-adopt-note": String(groupAdoptNote.level ?? "ok") }, String(groupAdoptNote.text ?? ""))),
								...shownProposals.map((proposal) => el("div", { key: proposal.id, className: styles.groupCard },
									el("div", { className: styles.cardHead },
										el("span", { className: styles.nameWrap, title: proposal.label }, proposal.label),
										el("span", { className: styles.tag, "data-proposal-kind": String(proposal.kind ?? "") }, t(proposal.kind === "new" ? "toolGovernProposalKindNew" : proposal.kind === "merge" ? "toolGovernProposalKindMerge" : "toolGovernProposalKindRemove")),
										el("span", { className: styles.tag }, proposal.evidence)),
									el("p", { className: styles.note }, (proposal.members ?? []).join(" · ")),
									el("div", { style: { display: "flex", gap: "6px", alignItems: "center" } },
										el("input", {
											className: styles.noteInput,
											style: { flex: 1 },
											value: groupLabelDrafts[proposal.id] ?? proposal.label,
											onChange: (event) => setGroupLabelDrafts((prev) => ({ ...prev, [proposal.id]: event.target.value })),
										}),
										proposal.kind !== "remove" && (proposal.members ?? []).length > 0
											? el("button", { type: "button", className: styles.toggle, "data-group-name-suggest": proposal.id, disabled: groupBusy || namingBusyKey !== null || modelNamingEnabled !== true, title: modelNamingEnabled !== true ? t("toolGovernNamingEnableHint") : t("toolGovernNamingSuggest"), onClick: () => suggestGroupName(proposal.id, proposal.id, groupLabelDrafts[proposal.id] ?? proposal.label, (proposal.members ?? []).map((m) => typeof m === "string" ? m : m?.name)) }, namingBusyKey === proposal.id ? t("toolGovernNamingBusy") : t("toolGovernNamingSuggest"))
											: null,
										el("button", { type: "button", className: styles.toggle, "data-group-adopt": proposal.id, disabled: groupBusy, onClick: () => adoptGroupProposal(proposal) }, t("toolGovernGroupAdopt"))))),
								proposals.length > 3
									? el("button", {
										type: "button",
										className: styles.toggle,
										style: { padding: "1px 8px", fontSize: "11px" },
										"data-proposal-expand": "true",
										onClick: () => setProposalOpen((v) => !v),
									}, proposalOpen === true ? t("toolGovernGroupCollapse") : t("toolGovernGroupShowAll"))
									: null),
					namingNote === null ? null : el("p", { key: "naming-note", className: namingNote.level === "error" ? styles.message : styles.note, "data-group-naming-note": String(namingNote.level ?? "ok") }, namingNote.text)),
				el("div", { className: styles.card, "data-capability-groups": "true" },
					el("div", { className: styles.cardHead },
						el("span", { className: styles.cardTitle }, t("toolGovernGroupsTitle")),
						help("toolGovernGroupsHelp"),
						el("span", { className: styles.tag }, String(capabilityGroups.length))),
					el("p", { className: styles.hint }, t(connections ? "toolGovernGraphHint" : "toolGovernGroupsDesc")),
					el("div", { className: styles.pillRow },
						...[false, true].map((value) => el("button", { key: String(value), type: "button", className: styles.toggle,
							"aria-pressed": connections === value, onClick: () => setConnections(value) }, t(value ? "toolGovernGraph" : "toolGovernList"))),
						groupFilter || groupFocus ? el("button", { type: "button", className: styles.toggle, onClick: () => { setGroupFocus(null); setGroupFilter(""); } }, t("toolGovernAll")) : null),
					capabilityGroups.length === 0 ? el("p", { className: styles.note }, t("toolGovernCapabilityEmpty")) : null,
					el("input", { type: "search", className: styles.noteInput, placeholder: t("toolGovernFilterGroup"), value: groupFilter, onChange: (event) => { setGroupFocus(null); setGroupFilter(event.target.value); } }),
					filtered.length === 0 && capabilityGroups.length ? el("p", { className: styles.note }, t("toolGovernNoMatches")) : null,
					...filtered.map((group) => {
						if (connections) {
							const sources = new Map();
							for (const name of memberNamesOf(group)) {
								const source = sourceOf(name);
								sources.set(source, (sources.get(source) ?? 0) + 1);
							}
							return el("div", { key: group.id, className: "pc_graphRow", "data-connection": group.id },
								el("button", { type: "button", className: styles.toggle, onClick: () => { setGroupFocus(group.id); setGroupFilter(group.label); setConnections(false); } }, group.label),
								el("span", { className: "pc_graphEdge", "aria-hidden": "true" }),
								el("div", { className: styles.pillRow }, ...[...sources].map(([key, count]) => el("button", { key, type: "button", className: styles.toggle,
									onClick: () => { setGroupFocus(null); setGroupFilter(key); } }, key + " · " + count))));
						}
						const samples = (state?.proposalUsage ?? []).find((row) => row.id === group.id);
						const rate = (row) => row.calls ? row.failures + "/" + row.calls : "—";
						const members = memberNamesOf(group);
						const isCustomGroup = isCustomLikeGroup(group);
						const configGroup = isCustomGroup ? (state?.config?.capabilityGroups ?? []).find((item) => item.id === group.id) : undefined;
						const manifestMembers = configGroup?.importManifest?.sourceMembers ?? group.importManifest?.sourceMembers;
						const originalNames = isCustomGroup
							? [...new Set((Array.isArray(manifestMembers) && manifestMembers.length > 0 ? manifestMembers : (Array.isArray(configGroup?.members) && configGroup.members.length > 0 ? configGroup.members : members)).filter((name) => typeof name === "string" && name !== ""))]
							: members;
						const availableSet = new Set(members);
						const open = groupOpen[group.id] === true;
						const shown = open ? originalNames : originalNames.slice(0, 6);
						const missingCandidates = isCustomGroup ? originalNames.filter((name) => !availableSet.has(name) && !isGovernanceInternalTool(name)).map((name) => clientMissingCandidate(name, configGroup)) : [];
						return el("div", { key: group.id, className: styles.groupCard },
							el("div", { className: styles.cardHead },
								el("span", { className: styles.nameWrap, title: group.label }, group.label),
								el("span", { className: styles.tag, "data-group-origin": group.kind === 'custom' ? (group.origin ?? 'custom') : group.kind }, t(originKeyOf(group))),
								isCustomGroup && originalNames.length !== members.length
									? el("span", { className: styles.tag, "data-group-member-total": String(originalNames.length), "data-group-available-count": String(members.length) }, formatToolGovern(t("toolGovernGroupMemberCount"), [["total", String(originalNames.length)], ["available", String(members.length)]]))
									: el("span", { className: styles.tag }, formatToolGovern(t("toolGovernGroupCount"), [["n", String(members.length)]])),
								el("span", { className: styles.tag }, formatToolGovern(t("toolGovernCapabilityConfidence"), [["value", String(Math.round((group.confidence ?? 0) * 100))]]))),
							samples ? el("p", { className: styles.note }, formatToolGovern(t("toolGovernSamples"), [["before", rate(samples.before)], ["after", rate(samples.after)]])) : null,
							evidenceNodeOf(group),
							el("div", { className: styles.pillRow },
								...shown.map((name) => {
									if (!isCustomGroup || availableSet.has(name)) return el("span", { key: group.id + ":" + name, className: styles.tag }, name);
									const internal = isGovernanceInternalTool(name);
									const label = internal ? t("toolGovernInternalTool") : t("toolGovernMemberUnavailable");
									return el("span", { key: group.id + ":" + name, className: styles.tag, "data-member-state": internal ? "internal" : "unavailable" },
										name,
										el("span", { style: { marginLeft: "4px", opacity: 0.85 } }, "（" + label + "）"));
								}),
								originalNames.length > 6
									? el("button", {
										type: "button",
										className: styles.toggle,
										style: { padding: "1px 8px", fontSize: "11px" },
										"data-group-expand": group.id,
										onClick: () => setGroupOpen((prev) => ({ ...prev, [group.id]: !open })),
									}, open ? t("toolGovernGroupCollapse") : t("toolGovernGroupShowAll"))
									: null),
							missingCandidates.length > 0
								? el("div", { style: { display: "flex", flexDirection: "column", gap: "4px" }, "data-group-missing": group.id },
									el("p", { className: styles.note }, t("toolGovernGroupMissingHint")),
									...missingCandidates.map((item) => missingActionRow(item, group.id)))
								: null,
							el("div", { className: styles.pillRow },
								el("button", { type: "button", className: styles.toggle, disabled: groupExportBusy, "data-group-export": group.id, onClick: () => exportGroupShare(group.id) }, t("toolGovernGroupExport")),
								isCustomGroup
									? el("button", { type: "button", className: styles.toggle, disabled: groupRecheckBusy || groupBusy, "data-group-recheck": group.id, onClick: () => recheckGroup(group.id) }, t("toolGovernGroupRecheck"))
									: null));
					}),
					groupShareNote === null ? null : el("p", { className: groupShareNote.level === "error" ? styles.message : styles.note, "data-group-export-note": groupShareNote.level ?? "ok" }, groupShareNote.text),
					groupShareText === "" ? null : el("textarea", { className: styles.noteInput, rows: 6, readOnly: true, value: groupShareText, "data-group-export-output": "true" }),
					groupInstallNote === null ? null : el("p", { className: groupInstallNote.level === "error" ? styles.message : styles.note, "data-group-install-note": groupInstallNote.level ?? "ok" }, groupInstallNote.text),
					el("div", { style: { display: "flex", flexDirection: "column", gap: "4px" } },
						el("span", { className: styles.name }, t("toolGovernSharedPool")),
						sharedPool.length === 0
							? el("p", { className: styles.note, "data-shared-pool": "true" }, t("toolGovernSharedPoolEmpty"))
							: el("div", { className: styles.pillRow, "data-shared-pool": "true" },
								...(sharedOpen === true ? sharedPool : sharedPool.slice(0, 8)).map((item) => el("span", { key: "pool-" + item.name, className: styles.tag, title: item.name }, item.name)),
								sharedPool.length > 8
									? el("button", {
										type: "button",
										className: styles.toggle,
										style: { padding: "1px 8px", fontSize: "11px" },
										"data-shared-expand": "true",
										onClick: () => setSharedOpen((v) => !v),
									}, sharedOpen === true ? t("toolGovernGroupCollapse") : t("toolGovernGroupShowAll"))
									: null),
						sharedCandidates.length === 0 ? null : el("div", { className: styles.pillRow, "data-shared-candidates": "true" },
							el("span", { className: styles.statLabel }, t("toolGovernSharedCandidates")),
							...(sharedOpen === true ? sharedCandidates : sharedCandidates.slice(0, 8)).map((item) => el("span", { key: "candidate-" + item.name, className: styles.tag, title: item.name }, item.name)))),
					fold({
						key: "custom-groups",
						title: t("toolGovernGroupCustomTitle"),
						desc: t("toolGovernGroupCustomDesc"),
						open: customOpen,
						setOpen: setCustomOpen,
						headProps: { "data-custom-fold": "true" },
						body: [
							el("div", { key: "custom-manage-heading", className: styles.name }, t("toolGovernGroupManageTitle")),
							...(state === null ? [] : (state.capabilityGroups ?? []).filter((group) => group.kind === "custom")).map((group) => el("div", { key: "rename-" + group.id, style: { display: "flex", flexWrap: "wrap", gap: "6px", alignItems: "center" } },
								el("input", {
									className: styles.noteInput,
									style: { flex: 1 },
									value: groupLabelDrafts["rename:" + group.id] ?? group.label,
									onChange: (event) => setGroupLabelDrafts((prev) => ({ ...prev, ["rename:" + group.id]: event.target.value })),
								}),
								memberNamesOf(group).length > 0
									? el("button", { type: "button", className: styles.toggle, "data-group-name-suggest-rename": group.id, disabled: groupBusy || namingBusyKey !== null || modelNamingEnabled !== true, title: modelNamingEnabled !== true ? t("toolGovernNamingEnableHint") : t("toolGovernNamingSuggest"), onClick: () => suggestGroupName(group.id, "rename:" + group.id, groupLabelDrafts["rename:" + group.id] ?? group.label, memberNamesOf(group)) }, namingBusyKey === group.id ? t("toolGovernNamingBusy") : t("toolGovernNamingSuggest"))
									: null,
								el("button", { type: "button", className: styles.toggle, "data-group-rename": group.id, disabled: groupBusy, onClick: () => renameCustomGroup(group) }, t("toolGovernGroupRename")),
								el("button", { type: "button", className: styles.toggle, "data-group-delete": group.id, disabled: groupBusy || memberEdit !== null, onClick: () => deleteCustomGroup(group) }, t("toolGovernGroupDelete")),
								memberEditor(group))),
							el("div", { style: { display: "flex", flexDirection: "column", gap: "6px", borderTop: "1px solid var(--dsw-alias-border-secondary, rgba(127,127,127,.18))", paddingTop: "8px" } },
								el("span", { className: styles.name }, t("toolGovernGroupImportTitle")),
								el("p", { className: styles.note }, t("toolGovernGroupImportHint")),
								el("textarea", {
									className: styles.noteInput,
									rows: 4,
									"data-group-import-input": "true",
									value: groupImportJson,
									onChange: (event) => setGroupImportJson(event.target.value),
								}),
								el("button", {
									type: "button",
									className: styles.toggle,
									"data-group-import": "true",
									disabled: groupImportBusy || groupImportJson.trim() === "",
									onClick: importGroup,
								}, t("toolGovernGroupImportBtn")),
								groupImportNote === null ? null : el("p", { className: groupImportNote.level === "error" ? styles.message : styles.note, "data-group-import-note": "true" }, groupImportNote.text),
								(groupImportMissingId !== null && (groupImportMissing ?? []).length > 0)
									? el("button", { type: "button", className: styles.toggle, disabled: groupRecheckBusy, "data-group-recheck": groupImportMissingId, onClick: () => recheckGroup(groupImportMissingId) }, t("toolGovernGroupRecheck"))
									: null,
								...(groupImportMissing ?? []).map((item) => missingActionRow(item, "import"))),
						],
					}))),
				panel("advanced", fold({
					key: "advanced",
					title: t("toolGovernAdvanced"),
					desc: t("toolGovernAdvancedDesc"),
					open: advancedOpen,
					setOpen: setAdvancedOpen,
					headProps: { "data-advanced-fold": "true" },
					body: [
						el("div", { className: styles.card },
							el("div", { className: styles.cardHead },
								el("span", { className: styles.cardTitle }, t("toolGovernAutoTitle")),
								help("toolGovernAutoHelp")),
							el("p", { className: styles.hint }, t("toolGovernAutoDesc")),
							el("label", { className: styles.checkRow },
								el("input", { type: "checkbox", checked: autoGroup, onChange: (event) => setAutoGroup(event.target.checked) }),
								t("toolGovernCapabilityAutoGroup")),
							el("label", { className: styles.checkRow },
								el("input", { type: "checkbox", "data-model-naming-enabled": "true", checked: modelNamingEnabled, onChange: (event) => { const next = event.target.checked === true; setModelNamingEnabled(next); if (!next) setModelNamingDesc(false); } }),
								t("toolGovernModelNamingEnabled")),
							el("label", { className: styles.checkRow },
								el("input", { type: "checkbox", "data-model-naming-desc": "true", checked: modelNamingDesc, disabled: modelNamingEnabled !== true, onChange: (event) => setModelNamingDesc(event.target.checked) }),
								t("toolGovernModelNamingDesc")),
							el("p", { className: styles.note }, t("toolGovernModelNamingHint")),
							el("label", { className: styles.checkRow },
								el("input", { type: "checkbox", checked: smartSelection, onChange: (event) => setSmartSelection(event.target.checked) }),
								t("toolGovernCapabilitySmartSelection")),
							el("label", { className: styles.checkRow, "data-sticky-row": "true" },
								el("input", { type: "checkbox", checked: stickySelection, "data-sticky-selection": "true", onChange: (event) => setStickySelection(event.target.checked) }),
								t("toolGovernCapabilitySticky")),
							el("p", { className: styles.hint, "data-sticky-hint": "true" }, t("toolGovernStickyHint")),
							el("div", { className: styles.field },
								el("div", { className: styles.cardHead },
									el("span", { className: styles.cardTitle }, t("toolGovernPlanningMode")),
									el("button", {
										type: "button",
										className: styles.pcSwitch,
										"data-follow-host": "true",
										"data-on": followHost === true ? "true" : "false",
										role: "switch",
										"aria-checked": followHost === true,
										"aria-label": t("toolGovernFollowHostShort"),
										onClick: () => setFollowHost((v) => { const next = !v; if (next === false && planningMode === "suggest") setPlanningMode("auto-safe"); return next; }),
									}, el("span", { className: styles.pcSwitchKnob })),
									el("span", { className: styles.note }, t("toolGovernFollowHostShort"))),
								el("select", { value: followHost === true ? (effectiveMode ?? planningMode) : planningMode, disabled: followHost === true, onChange: (event) => setPlanningMode(event.target.value) },
									el("option", { value: "suggest" }, t("toolGovernPlanningSuggest")),
									el("option", { value: "auto-read" }, t("toolGovernPlanningAutoRead")),
									el("option", { value: "auto-safe" }, t("toolGovernPlanningAutoSafe"))),
								followHost === true
									? el("p", { className: styles.note }, formatToolGovern(t("toolGovernFollowHostHint"), [["mode", effectiveModeLabel]]))
									: null),
							el("label", { className: styles.field },
								t("toolGovernRolloutPercent"),
								el("input", { type: "number", min: 0, max: 100, value: rolloutPercent, onChange: (event) => setRolloutPercent(event.target.value), style: { width: "120px" } })),
							el("label", { className: styles.checkRow },
								el("input", { type: "checkbox", checked: autoRollback, onChange: (event) => setAutoRollback(event.target.checked) }),
								t("toolGovernAutoRollback")),
							el("label", { className: styles.field },
								t("toolGovernMaxReplans"),
								el("input", { type: "number", min: 0, max: 10, value: maxReplans, onChange: (event) => setMaxReplans(event.target.value), style: { width: "120px" } })),
							state?.rollout?.disabled === true ? el("p", { className: styles.message, "data-warn": "true" }, state.rollout.reason ?? t("toolGovernRollbackActive")) : null),
						el("div", { className: styles.card },
							el("div", { className: styles.cardHead },
								el("span", { className: styles.cardTitle }, t("toolGovernCompositeTitle")),
								el("span", { className: styles.tag }, String(state?.compositeCount ?? 0))),
							el("p", { className: styles.hint }, t("toolGovernCompositeDesc")),
							compositeOpen === true ? el("textarea", { className: styles.noteInput, rows: 10, value: compositeJson, onChange: (event) => setCompositeJson(event.target.value) }) : null,
							el("div", { className: styles.pillRow },
								el("button", {
									type: "button",
									className: styles.toggle,
									"data-composite-fold": "true",
									"aria-expanded": compositeOpen === true ? "true" : "false",
									onClick: () => setCompositeOpen((v) => !v),
								}, compositeOpen === true ? t("toolGovernCompositeHide") : t("toolGovernCompositeEdit")),
								el("button", { type: "button", className: styles.toggle, disabled: compositeBusy || state === null, onClick: saveComposites }, t("toolGovernCompositeSave"))),
							(state?.compositeConflicts ?? []).length > 0 ? el("p", { className: styles.message, "data-warn": "true" }, (state.compositeConflicts).join(", ")) : null),
						el("div", { className: styles.card },
							el("div", { className: styles.cardHead },
								el("span", { className: styles.cardTitle }, t("toolGovernEvalTitle")),
								el("span", { className: styles.tag }, String(evaluation?.summary?.count ?? 0))),
							el("p", { className: styles.hint }, t("toolGovernEvalDesc")),
							evaluation === null
								? el("p", { className: styles.note }, t("toolGovernEvalEmpty"))
								: el("p", { className: styles.message }, formatToolGovern(t("toolGovernEvalSummary"), [
									["count", String(evaluation.summary?.count ?? 0)],
									["recall", String(evaluation.summary?.recall ?? 0)],
									["precision", String(evaluation.summary?.precision ?? 0)],
									["active", String(evaluation.summary?.avgActiveTools ?? 0)],
									["bytes", String(evaluation.summary?.governedSchemaBytes ?? 0)],
									["reduction", String(evaluation.summary?.schemaReductionPct ?? 0)],
								])),
							el("p", { className: styles.note }, t("toolGovernEvalNote")),
							el("button", { type: "button", className: styles.toggle, disabled: evalBusy, onClick: runEvaluation }, t("toolGovernEvalRun"))),
						el("div", { className: styles.card },
							el("div", { className: styles.cardHead },
								el("span", { className: styles.cardTitle }, t("toolGovernLimitsTitle")),
								help("toolGovernLimitsHelp")),
							el("p", { className: styles.hint }, t("toolGovernLimitsDesc")),
							el("label", { className: styles.field },
								t("toolGovernMaxActive"),
								el("input", { type: "number", min: 4, max: 100, value: maxActive, onChange: (event) => setMaxActive(event.target.value), style: { width: "120px" } })),
							el("label", { className: styles.field },
								t("toolGovernMaxShared"),
								el("input", { type: "number", min: 0, max: 32, value: sharedMax, onChange: (event) => setSharedMax(event.target.value), style: { width: "120px" } })),
							el("label", { className: styles.field },
								t("toolGovernSharedDecay"),
								el("input", { type: "number", min: 1, max: 365, "data-shared-decay-days": "true", value: sharedDecay, onChange: (event) => setSharedDecay(event.target.value), style: { width: "120px" } })),
							el("label", { className: styles.field },
								t("toolGovernHidden"),
								el("textarea", { value: hidden, onChange: (event) => setHidden(event.target.value), rows: 3, className: styles.noteInput })),
							el("label", { className: styles.field },
								t("toolGovernPinned"),
								el("textarea", { value: pinned, onChange: (event) => setPinned(event.target.value), rows: 3, className: styles.noteInput })),
							el("label", { className: styles.checkRow },
								el("input", { type: "checkbox", checked: optimize, onChange: (event) => setOptimize(event.target.checked) }),
								t("toolGovernOptimize")),
							el("button", { type: "button", className: styles.toggle, disabled: busy || state === null, onClick: save }, t("toolGovernSave")),
							el("p", { key: "learned-aliases", className: styles.note, "data-learned-aliases": String(selectedAgent?.learnedAliasCount ?? 0) }, formatToolGovern(t("toolGovernLearnedAliases"), [["n", String(selectedAgent?.learnedAliasCount ?? 0)]])),
							el("p", { key: "semantic-bridge", className: styles.note, "data-semantic-bridge": String(state?.semanticBridge?.status ?? "disabled") }, state?.semanticBridge?.enabled === true
								? formatToolGovern(t("toolGovernSemanticBridge"), [["port", String(state.semanticBridge.port)], ["status", t(state.semanticBridge.status === "running" ? "toolGovernSemanticRunning" : state.semanticBridge.status === "starting" ? "toolGovernSemanticStarting" : state.semanticBridge.status === "error" ? "toolGovernSemanticError" : "toolGovernSemanticOff")]])
								: t("toolGovernSemanticOff"))),
					],
				})));
		}

		function createPanel(ctx) {
			const translate = ctx.locale.bind(NS);
			// 主视图的当前会话优先；旧版或未注入会话服务时仍可打开面板。
			const optional = (name) => {
				try { return typeof ctx.get === "function" ? ctx.get(name) : ctx[name]; } catch { return null; }
			};
			const sessionsService = optional("sessions");
			const liveUiSession = optional("uiSession");
			function selectMainSessionId(state) {
				const rows = state?.byId ?? {};
				for (const id of Object.keys(rows)) {
					const retained = rows[id]?.retainedBy?.mainView;
					if (typeof retained === "number" ? retained > 0 : retained === true) return id;
				}
				return null;
			}
			function useNoSessionId() { return null; }
			function readLiveSessionId() {
				try {
					const current = liveUiSession?.current;
					const value = typeof current?.getSnapshot === "function" ? current.getSnapshot() : current?.value;
					return typeof value?.key === "string" ? value.key : null;
				} catch { return null; }
			}
			function useLiveSessionId() {
				const [id, setId] = react.useState(readLiveSessionId);
				react.useEffect(() => {
					const source = liveUiSession?.current;
					if (source === null || source === undefined || typeof source.subscribe !== "function") return undefined;
					const sync = () => setId(readLiveSessionId());
					sync();
					const off = source.subscribe(sync);
					return () => { try { if (typeof off === "function") off(); } catch {} };
				}, []);
				return id;
			}
			function currentSessionIdFromService() {
				try {
					const snapshot = sessionsService?.list?.getSnapshot?.() ?? sessionsService?.list?.get?.();
					return selectMainSessionId(snapshot);
				} catch { return null; }
			}
			// 槽位若提供 useSessions 就跟随当前选中会话；没有时保持 null（服务端回退到代表会话）。
			function useCurrentSessionId(useSessions) {
				const live = useLiveSessionId();
				const hook = typeof useSessions === "function" ? useSessions : useNoSessionId;
				const retained = hook(selectMainSessionId);
				return live ?? retained ?? currentSessionIdFromService();
			}

			function Panel({ t, styles, useSessions, call, copyToClipboard, onMarketJump, onState }) {
				const sessionId = useCurrentSessionId(useSessions);
				return el(react.Fragment, null,
					el("style", null, css),
					el(ToolGovernanceSection, {
						t: (key) => Object.hasOwn(zh, key) ? translate(key) : t(key),
						styles: { ...styles, ...panelStyles },
						sessionId, call, copyToClipboard, onMarketJump, onState,
					}));
			}

			function Dialog({ close, ...props }) {
				const ref = react.useRef(null);
				const { t, styles } = props;
				react.useLayoutEffect(() => {
					const node = ref.current;
					node.showModal();
					return () => node.close();
				}, []);
				return el("dialog", {
					ref, className: "pc_govDialog", "aria-label": translate("toolGovernTitle"),
					onCancel: close,
					onClick: (event) => { if (event.target === event.currentTarget) close(); },
				}, el("div", { className: styles.modalCard, style: { maxWidth: 760, maxHeight: "82vh", overflow: "auto" } },
					el("div", { className: styles.rowTop, style: { justifyContent: "space-between" } },
						el("strong", { className: styles.name }, translate("toolGovernLabel")),
						el("button", {
							type: "button", className: styles.trashBtn, style: { fontSize: 14, padding: "4px 8px" },
							title: t("closeModal"), "aria-label": t("closeModal"), onClick: close,
						}, "✕")),
					el(Panel, { ...props, onMarketJump: close })));
			}

			// 展开功能包才读取开关状态。此处只打开面板，写操作仍在面板内。
			function Toolbar(props) {
				const { call, styles } = props;
				const [state, setState] = react.useState(null);
				const [open, setOpen] = react.useState(false);
				react.useEffect(() => {
					let active = true;
					call("/plugin-console/tool-governance/state").then((data) => {
						if (active) setState(data ?? { status: "error" });
					}).catch(() => { if (active) setState({ status: "error" }); });
					return () => { active = false; };
				}, [call]);
				const enabled = state?.enabled === true && state?.status === "running" && !state?.error;
				return el(react.Fragment, null,
					el("button", {
						type: "button", className: styles.toolItem,
						"data-active": String(enabled), "data-busy": String(state === null),
						"aria-haspopup": "dialog", "aria-label": translate("toolGovernLabel"),
						title: translate(state?.status === "error" ? "toolGovernLoadFailed" : "toolGovernTitle"),
						disabled: state === null, onClick: () => setOpen(true),
					}, translate("toolGovernLabel") + (enabled ? " ✓" : "")),
					open ? el(Dialog, { ...props, close: () => setOpen(false), onState: setState }) : null);
			}

			function Inline(props) {
				const { styles, open, toggle } = props;
				return el(react.Fragment, null,
					el("button", {
						type: "button", className: styles.toggle, style: { marginRight: "8px", marginBottom: "8px" },
						"aria-expanded": open, title: translate("toolGovernTitle"), onClick: toggle,
					}, translate("toolGovernLabel")),
					open ? el("div", { className: "pc_govInline" }, el(Panel, props)) : null);
			}
			return { id: "govern", Toolbar, Inline };
		}

		function apply(ctx) {
			ctx.effect(() => ctx.locale.register(NS, { zh, en }), "tool-govern: dictionaries");
			ctx.effect(() => {
				const key = Symbol.for("dsh.console.extensions.v1");
				const panels = window[key] ??= new Map();
				const descriptor = createPanel(ctx);
				const notify = () => window.dispatchEvent(new CustomEvent("pc-console-extensions-change"));
				panels.set("govern", descriptor);
				notify();
				return () => {
					if (panels.get("govern") !== descriptor) return;
					panels.delete("govern");
					notify();
				};
			}, "tool-govern: console extension");
		}
		return { inject: ["locale"], apply, planStepText, ToolGovernanceSection };
	}
});
