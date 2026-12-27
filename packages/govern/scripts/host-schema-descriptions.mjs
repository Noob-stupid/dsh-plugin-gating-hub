// Experimental annotation-only projection for eval-host-budget. Never installed as a host patch.
// Any change to the exact parameter schema (including defaults or wording) requires a new review.
import { createHash } from 'node:crypto'

const reviewed = {
  read: {
    hash: '28223422cf35fc7c2b528ab35ce96840f5c74026e56de2b4f1f9bc3f4261a4b8',
    labels: {
      'file_path': 'Backend-resolved path',
      'offset': 'First line (1-based, default 1)',
      'limit': 'Max lines (default 100)',
    },
  },
  write: {
    hash: 'fe27a52e4abb358a2fb3adabc059d431531800f7e536f8390a4927fc8a9d7556',
    labels: {
      'file_path': 'Backend-resolved path',
      'content': 'Full UTF-8 text',
    },
  },
  edit: {
    hash: '5f33bca757f5d5eca23f65bcc4fba78f727373c38e9c9280f8d9b6eb4c1b5db8',
    labels: {
      'file_path': 'Backend-resolved path',
      'old_string': 'Exact match',
      'new_string': 'Replacement, empty to delete',
      'replace_all': 'Default false requires a unique match',
    },
  },
  glob: {
    hash: 'd9a178cb82d2943ebcdd5ba3a034b09002994018add24139fee80a4aac1f14d3',
    labels: {
      'pattern': 'No /: match basename at any depth. Use / to anchor depth.',
      'path': 'Default and base: workspace',
    },
  },
  grep: {
    hash: '2923f36d932ac82bffa39e87b9fbb0e85a50f272e8f9e9ef140244f4b4c8afe8',
    labels: {
      'pattern': 'Ripgrep regex',
      'path': 'File or dir. Default and base: workspace',
      'include': 'One glob, no negation',
    },
  },
  create_goal: {
    hash: 'ecd856bd5ab0791ded562a467897dd300d45078b3759ad552e442e376cb78d55',
    labels: {
      'objective': 'Concrete goal from user request',
      'max_goal_rounds': 'Positive safe integer round cap',
    },
  },
  update_goal: {
    hash: '669ff296d039c33954bf5de75ca064d671d7eafc32c5e57f73be32d0505f5f4c',
    labels: {
      'goal_id': 'Exact get_goal ID',
      'revision': 'Exact positive get_goal revision',
      'action': 'edit|pause|resume|complete|blocked',
      'objective': 'Edit only: new objective',
      'max_goal_rounds': 'Edit only: new cap',
      'blocked_reason': 'Required for blocked only',
    },
  },
  todo_write: {
    hash: '50fd402335241ae84b6e6157ddc30659c10b4bb9d51070181adb61f28fe29cb7',
    labels: {
      'todos': 'Replace entire list',
      'todos[].content': 'Short imperative',
      'todos[].status': 'pending|in_progress|completed',
    },
  },
  job_output: {
    hash: 'd7f15fec7442a4978c619649d9cb8b6e8013bb7091309fd60b7430a8336fddac',
    labels: {
      'job_id': 'ID from job start',
      'wait': 'Wait for exit or timeout. Timeout leaves job running.',
      'timeout_ms': 'Wait only. Configured default and maximum apply.',
    },
  },
  job_kill: {
    hash: 'c8a5f3f4ffc184b4fc334b22e1a373ec3fbadf27fc99937dada6782c6cc3d3bb',
    labels: {
      'job_id': 'ID from job start',
      'reason': 'Short reason logged and sent to job',
    },
  },
  ask_user_question: {
    hash: '58adb302897a1b16a7e4d88d63edd4726ba151499741a4c4ab16fa170cb462a5',
    labels: {
      'questions': 'Ask before proceeding',
      'questions[].id': 'Stable ID echoed in answer',
      'questions[].question': 'Question',
      'questions[].header': 'Short heading',
      'questions[].options': 'Put recommendation first, tagged (Recommended)',
      'questions[].options[].label': 'Short label',
      'questions[].options[].description': 'One sentence on tradeoff',
      'questions[].multi_select': 'Allow multiple (default false)',
    },
  },
  skill: {
    hash: '4d1ee145bf3a31458b46d002747affcd5ec5b8143daf7520ea66e47767d677e5',
    labels: {
      'name': 'Exact listed skill name',
    },
  },
  send_message: {
    hash: '33d8c3320e9e97b34ab9234e0cd0723256be3e6a1b6a1c09b035d34c95522fa4',
    labels: {
      'subagent_id': 'ID from background start',
      'message': 'Message to child',
    },
  },
  interrupt_agent: {
    hash: 'bdeec01a6f7a4f8d0bb404248627eb5102c3da25ea7f0085a1535a7be432e2f9',
    labels: {
      'agent_id': 'Running agent ID',
    },
  },
  workflow: {
    hash: '0126a685d42a7a8dd6005936c2483a25a389c97ba05d2cf569e33cf6c7a8bb50',
    labels: {
      'script': 'Plain JS, top-level await OK. No export const meta. End with return <JSON value>.',
      'meta': 'JSON only, no code',
      'meta.name': 'Short kebab-case name',
      'meta.description': 'One-line purpose',
      'meta.whenToUse': 'When to use',
      'meta.phases': 'Phase list for phase()',
      'meta.phases[].title': 'Exact phase() title',
      'meta.phases[].detail': 'One-line phase detail',
      'meta.phases[].provider': 'Phase provider override',
      'meta.phases[].model': 'Phase model override',
      'args': 'JSON for global args. Wrap lists in an object.',
    },
  },
}

export function compactForProbe(tool) {
  const rule = Object.hasOwn(reviewed, tool.name) ? reviewed[tool.name] : null
  if (!rule || createHash('sha256').update(JSON.stringify(tool.parameters)).digest('hex') !== rule.hash) return tool
  const parameters = structuredClone(tool.parameters)
  for (const [path, text] of Object.entries(rule.labels)) {
    let schema = parameters
    for (const token of path.split('.')) {
      schema = token.endsWith('[]') ? schema.properties[token.slice(0, -2)].items : schema.properties[token]
    }
    if (typeof schema.description !== 'string') throw new Error('Review missing annotation: ' + path)
    schema.description = text
  }
  return { ...tool, parameters }
}
