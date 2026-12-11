/**
 * Starting points for a new map, one per layout. Each gives the layout a shape
 * worth looking at from the first second, with words a person would replace.
 */

import { docFromTree, createDoc } from './model.js'

const leaf = (text) => ({ text })

export const TEMPLATES = [
  {
    id: 'mindmap',
    name: 'Mind map',
    description: 'Ideas branch out on both sides',
    tree: { text: 'Central topic', children: [] },
  },
  {
    id: 'logic-right',
    name: 'Logic chart',
    description: 'Weigh options left to right',
    tree: {
      text: 'Decision',
      children: [
        { text: 'Option A', children: [leaf('Pros'), leaf('Cons')] },
        { text: 'Option B', children: [leaf('Pros'), leaf('Cons')] },
      ],
    },
  },
  {
    id: 'org',
    name: 'Org chart',
    description: 'Teams and who reports to whom',
    tree: {
      text: 'Team lead',
      children: [
        { text: 'Design', children: [leaf('Research')] },
        { text: 'Engineering', children: [leaf('Front end'), leaf('Back end')] },
        { text: 'Operations', children: [leaf('Support')] },
      ],
    },
  },
  {
    id: 'timeline',
    name: 'Timeline',
    description: 'Milestones along one line',
    tree: {
      text: 'Project',
      children: [leaf('Kickoff'), leaf('Plan'), leaf('Build'), leaf('Launch')],
    },
  },
  {
    id: 'fishbone',
    name: 'Fishbone',
    description: 'Causes behind one effect',
    tree: {
      text: 'Effect',
      children: ['People', 'Process', 'Tools', 'Materials', 'Environment', 'Measurement'].map(leaf),
    },
  },
]

export function docFromTemplate(id = 'mindmap') {
  const template = TEMPLATES.find((t) => t.id === id) ?? TEMPLATES[0]
  if (!template.tree.children.length) return createDoc({ layout: template.id })
  return docFromTree(template.tree, { title: 'Untitled map', layout: template.id })
}
