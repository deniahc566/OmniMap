/**
 * The map shown on a first run, so the canvas is never an empty page.
 */

import { docFromTree } from './model.js'

const TREE = {
  text: 'Product launch',
  icons: ['🚀'],
  children: [
    {
      text: 'Research',
      children: [
        { text: 'Customer interviews', note: 'Aim for 12 sessions before the design review.' },
        { text: 'Competitor teardown' },
        { text: 'Pricing survey' },
      ],
    },
    {
      text: 'Design',
      children: [
        { text: 'Wireframes' },
        { text: 'Design system', children: [{ text: 'Colour tokens' }, { text: 'Typography scale' }] },
        { text: 'Prototype', icons: ['⭐'] },
      ],
    },
    {
      text: 'Build',
      children: [
        { text: 'API contract' },
        { text: 'Front end', children: [{ text: 'Editor' }, { text: 'Dashboard' }] },
        { text: 'Test plan', icons: ['⚠️'] },
      ],
    },
    {
      text: 'Go to market',
      children: [
        { text: 'Landing page', link: 'https://example.com' },
        { text: 'Launch email' },
        { text: 'Press kit' },
      ],
    },
    {
      text: 'Timeline',
      children: [
        { text: 'Beta in March' },
        { text: 'Public launch in May', icons: ['🎯'] },
      ],
    },
  ],
}

export function createSampleDoc() {
  return docFromTree(TREE, { title: 'Product launch', themeId: 'ink', layout: 'mindmap' })
}