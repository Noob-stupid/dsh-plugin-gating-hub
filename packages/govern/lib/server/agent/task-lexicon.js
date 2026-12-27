/**
 * [INPUT]: 用户任务原文（中文口语或英文）。
 * [OUTPUT]: 补充给 policy 排序的英文意图词干（只增不减，不改动原 token）。
 * [POS]: 中文口语动作 + 对象组合的意图词表桥，避免整句背诵式硬编码。
 * [PROTOCOL]: Update this header on change.
 */
/**
 * 提取中文任务中「动作 + 对象」明确组合的意图词干，供现有 scoreTool/scoreCapability 复用。
 * 每条规则都带对象边界或否定边界：单说“模拟”或“连接”不会命中硬件仿真或硬件接线。
 * 注：add_resource 的口语冷启动交给 learning 别名学习层，避免在冷启动阶段误抢占同描述工具。
 */
function intentTokens(taskText) {
  const text = String(taskText ?? '')
  if (text.trim() === '') return []
  const tokens = new Set()
  const add = (words) => { for (const word of words) tokens.add(word) }

  // 装配盘点（区别于改接线/跑仿真）：板子/元器件对象 + 列举或查询动作，且不是改接或仿真指令。
  if (/(?:板子|电路板|开发板|元器件|元件)/u.test(text)
    && /(?:列|盘点|看看|查看|查查|有哪些|有什么|什么|接了|装了)/u.test(text)
    && !/(?:接到|连到|改接|换成|仿真|模拟运行)/u.test(text)) {
    add(['hw_get_assembly', 'get_assembly', 'assembly'])
  }

  // 引脚/器件连线编辑：必须有硬件引脚/器件上下文，避免“把数据库连到服务器”误选硬件接线。
  if (/(?:引脚|针脚|pir|esp32|元件|器件|板子)/iu.test(text) && /(?:接到|接上|连到|连上|接线|改接)/u.test(text)) {
    add(['edit_assembly', 'wire'])
  }
  // 工程/电路存盘：存盘一词，或“保存”搭配工程/电路/装配对象（避免纯文本/记忆保存误选）。
  if (/(?:存盘)/u.test(text) || (/(?:保存)/u.test(text) && /(?:项目|工程|图纸|电路|装配|接线)/u.test(text))) {
    add(['save_project', 'save', 'project'])
  }

  // 对端进展口语问法（“在忙什么/改到哪”），与 catalog 已有的 peer_work 词干桥一致。
  if (/(?:队友|同伴|协作者|对端|对方|另一个智能体)/u.test(text) && /(?:在忙|忙什么|忙啥|改到哪|做到哪|进展如何)/u.test(text)) {
    add(['peer_work', 'doing', 'work_status'])
  }
  // 查询已达成的共识（区别于写入新公约）：说好的/商定 + 查询动作。
  if (/(?:说好的|当初说|商定的|谈好的|达成共识)/u.test(text) && /(?:查|看看|确认|核对|叫什么|有哪些)/u.test(text)) {
    add(['conventions', 'agreed'])
  }
  // 写入双方共同遵守的规范：明确共同约束语义 + 规范对象 + 添加/写入动作。
  if (/(?:共同遵守|共同遵循|双方遵守|共同约定)/u.test(text)
    && /(?:规范|公约|规则|准则)/u.test(text)
    && /(?:添加|加入|写进|写入|补充|登记)/u.test(text)) {
    add(['declare', 'connection_declare'])
  }

  return [...tokens]
}

export { intentTokens }
