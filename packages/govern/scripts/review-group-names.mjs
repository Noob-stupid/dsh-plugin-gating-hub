// Generate a self-contained review form. No model call and no changes to the user's groups.
import { readFileSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { prepareGroups, reviewNames, validGroupLabel } from '../lib/server/agent/group-naming.js'

export function renderReview(rows) {
  prepareGroups(rows)
  reviewNames(rows)
  if (rows.length < 20 || rows.some(row => !validGroupLabel(row.suggestion) || row.accepted !== null))
    throw new Error('Start from at least 20 unreviewed suggestions')
  const source = JSON.stringify(rows.map(({ id, members, suggestion }) => ({
    id, members: members.map(m => typeof m === 'string' ? m : m.name), suggestion, accepted: null,
  }))).replaceAll('<', '\\u003c')
  return `<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>协作组命名抽检</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f5f7fa;color:#163344;font:15px/1.55 "Microsoft YaHei",sans-serif}
main,header{max-width:950px;margin:auto;padding:20px}h1{margin:0;font-size:25px}p{color:#52667a}
nav{position:sticky;top:0;background:#153c4c;color:white;display:flex;flex-wrap:wrap;gap:12px;padding:12px 5%;align-items:center;justify-content:space-between}
button{background:white;color:#234354;font:inherit;border:1px solid #b8c8d3;border-radius:8px;padding:6px 15px;cursor:pointer}
article{padding:16px;margin:0 0 10px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;background:white;border:1px solid #dae2e9;border-radius:12px}
section{flex:1;min-width:min(280px,100%)}code{font-size:13px;display:block;color:#547084;overflow-wrap:anywhere;margin-top:4px}
button[aria-pressed=true]{background:#086758;color:white}button.reject[aria-pressed=true]{background:#913620}
</style>
<header><h1>协作组命名抽检</h1><p>对照成员工具，判断名称能否准确、简洁地说明共同用途。再次点击可以撤销。至少评审 20 组且认可率达到 80% 才算达标。结果仅在本页保留，关闭前请导出。</p></header>
<nav><output aria-live="polite"></output><button id="save">导出评审记录</button></nav><main></main>
<script>
const rows = ${source}
${reviewNames.toString()}
function refresh(){
  const {reviewed,accepted,thresholdMet}=reviewNames(rows)
  document.querySelector('output').textContent='已评 '+reviewed+' / '+rows.length+'　认可 '+accepted+'　'+(reviewed?(100*accepted/reviewed).toFixed(0)+'%':'—')+'　'+(reviewed<20?'待评审':thresholdMet?'达标':'未达标')
}
for(const [index,row] of rows.entries()){
  const card=document.createElement('article'), detail=document.createElement('section')
  const title=document.createElement('strong'), members=document.createElement('code')
  title.textContent=String(index+1).padStart(2,'0')+'　'+row.suggestion
  members.textContent=row.members.join(' · ')
  detail.append(title,members);card.append(detail)
  for(const ok of [true,false]){
    const button=document.createElement('button')
    button.className=ok?'accept':'reject'
    button.textContent=ok?'认可':'需修改'
    button.setAttribute('aria-pressed','false')
    button.onclick=()=>{
      row.accepted=row.accepted===ok?null:ok
      for(const b of card.querySelectorAll('button')) b.setAttribute('aria-pressed',String(row.accepted===(b.className==='accept')))
      refresh()
    }
    card.append(button)
  }
  document.querySelector('main').append(card)
}
refresh()
document.querySelector('#save').onclick=()=>{
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([JSON.stringify(rows,null,2)],{type:'application/json'}))
  a.download='reviews.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
</script></html>`
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { input: { type: 'string' }, out: { type: 'string' } } })
  const rows = JSON.parse(readFileSync(values.input ?? new URL('../eval/naming-review/candidates.json', import.meta.url), 'utf8'))
  writeFileSync(values.out ?? 'review.html', renderReview(rows), { flag: 'wx' })
}
