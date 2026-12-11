/** OmniMap's mark: one ink topic with three branches, the last one in the accent. */
import React from 'react'

export function BrandMark({ className = 'brand__mark' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <g fill="none" strokeWidth="1.8" strokeLinecap="round">
        <path d="M10 10.5 C13 10.5 13 5 16.5 5" stroke="currentColor" opacity=".55" />
        <path d="M10.5 12 H16.5" stroke="currentColor" opacity=".55" />
        <path d="M10 13.5 C13 13.5 13 19 16.5 19" stroke="var(--accent)" />
      </g>
      <circle cx="7" cy="12" r="4.2" fill="currentColor" />
      <circle cx="19" cy="5" r="2.3" fill="currentColor" opacity=".55" />
      <circle cx="19" cy="12" r="2.3" fill="currentColor" opacity=".55" />
      <circle cx="19" cy="19" r="2.3" fill="var(--accent)" />
    </svg>
  )
}
