import type { ReactNode } from 'react';
import { brandOf } from '../lib/brands';
import { BrandIcon } from './BrandIcon';

export type CatalogBrandKey =
  // AI Companies & Models
  | 'openai'
  | 'anthropic'
  | 'google'
  | 'meta'
  | 'xai'
  | 'deepseek'
  | 'qwen'
  | 'mistral'
  | 'moonshot'
  | 'microsoft'
  | 'ollama'
  | 'huggingface'
  | 'omniroute'
  | 'lmstudio'
  | 'openrouter'
  | 'groq'
  | 'perplexity'
  | 'nvidia'
  | 'cohere'
  | 'localai'
  // Apps & Connectors
  | 'github'
  | 'notion'
  | 'slack'
  | 'discord'
  | 'linear'
  | 'jira'
  | 'figma'
  | 'canva'
  | 'runway'
  | 'elevenlabs'
  | 'blender'
  | 'webflow'
  | 'stripe'
  | 'supabase'
  | 'postgres'
  | 'sqlite'
  | 'docker'
  | 'vercel'
  | 'cloudflare'
  | 'aws'
  | 'gdrive'
  | 'gmail'
  | 'gcalendar'
  | 'todoist'
  | 'evernote'
  | 'zapier'
  | 'fireflies'
  | 'playwright'
  | 'obsidian'
  | 'filesystem'
  | 'memory'
  | 'time';

export type BrandKey = CatalogBrandKey | 'fallback';

export interface BrandDefinition {
  label: string;
  accent: string;
  bg: string;
  fg: string;
  border?: string;
  glyph: ReactNode;
}

export interface BrandLogoProps {
  id?: string;
  name?: string;
  size?: number;
  className?: string;
}

export interface FallbackBrandStyle {
  initials: string;
  from: string;
  to: string;
  accent: string;
  gradId: string;
}

export const BRAND_CATALOG: Record<CatalogBrandKey, BrandDefinition> = {
  // ── AI Companies & Models ──────────────────────────────────────────────────
  openai: {
    label: 'OpenAI',
    accent: '#10a37f',
    bg: 'linear-gradient(135deg, #10a37f 0%, #0b7d61 100%)',
    fg: '#ffffff',
    glyph: (
      <g fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 3.2a3.7 3.7 0 0 1 3.4 2.25l.04.1a3.7 3.7 0 0 1 3.92 5.45 3.7 3.7 0 0 1-1.93 5.88 3.7 3.7 0 0 1-5.43 3.92 3.7 3.7 0 0 1-5.88-1.93 3.7 3.7 0 0 1-3.92-5.43 3.7 3.7 0 0 1 1.93-5.88A3.7 3.7 0 0 1 12 3.2Z" />
        <path d="M9.4 7.5 14.6 7.5 17.2 12 14.6 16.5 9.4 16.5 6.8 12 Z" />
        <path d="M12 3.4v4.1M19.4 7.7l-3.5 2.05M19.4 16.3l-3.5-2.05M12 20.6v-4.1M4.6 16.3l3.5-2.05M4.6 7.7l3.5 2.05" />
      </g>
    ),
  },
  anthropic: {
    label: 'Anthropic',
    accent: '#d97757',
    bg: 'linear-gradient(135deg, #e07b58 0%, #c15a39 100%)',
    fg: '#fff7f2',
    glyph: (
      <g stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
        <line x1="12" y1="3" x2="12" y2="21" />
        <line x1="3" y1="12" x2="21" y2="12" />
        <line x1="5.6" y1="5.6" x2="18.4" y2="18.4" />
        <line x1="18.4" y1="5.6" x2="5.6" y2="18.4" />
        <line x1="8.6" y1="3.8" x2="15.4" y2="20.2" strokeWidth="1.35" opacity="0.85" />
        <line x1="15.4" y1="3.8" x2="8.6" y2="20.2" strokeWidth="1.35" opacity="0.85" />
      </g>
    ),
  },
  google: {
    label: 'Google Gemini',
    accent: '#4285f4',
    bg: 'linear-gradient(135deg, #172554 0%, #0f172a 100%)',
    fg: '#ffffff',
    glyph: (
      <>
        <defs>
          <linearGradient id="brand-grad-google" x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#4285f4" />
            <stop offset="45%" stopColor="#9b72cb" />
            <stop offset="78%" stopColor="#d96570" />
            <stop offset="100%" stopColor="#f4b400" />
          </linearGradient>
        </defs>
        <path
          fill="url(#brand-grad-google)"
          d="M12 2.2C12 8.1 15.9 12 21.8 12C15.9 12 12 15.9 12 21.8C12 15.9 8.1 12 2.2 12C8.1 12 12 8.1 12 2.2Z"
        />
      </>
    ),
  },
  meta: {
    label: 'Meta',
    accent: '#0081fb',
    bg: 'linear-gradient(135deg, #0084ff 0%, #005ad4 100%)',
    fg: '#ffffff',
    glyph: (
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M5.1 16.5C3.4 16.5 2.5 14.9 2.5 12.7C2.5 9.6 4.4 6.8 6.8 6.8C8.9 6.8 10.3 8.9 12 11.7C13.7 8.9 15.1 6.8 17.2 6.8C19.6 6.8 21.5 9.6 21.5 12.7C21.5 14.9 20.6 16.5 18.9 16.5C17 16.5 15.6 14.7 13.7 11.7L12 9.1L10.3 11.7C8.4 14.7 7 16.5 5.1 16.5Z"
      />
    ),
  },
  xai: {
    label: 'xAI',
    accent: '#f4f4f5',
    bg: 'linear-gradient(135deg, #1f1f23 0%, #09090b 100%)',
    fg: '#ffffff',
    border: 'rgba(255, 255, 255, 0.22)',
    glyph: (
      <g fill="currentColor">
        <path d="M4.2 4.2H7.7L19.8 19.8H16.3L4.2 4.2Z" />
        <path d="M16.1 4.2H19.4L13.2 11.3L11.5 9.3L16.1 4.2Z" />
        <path d="M4.6 19.8L10.6 12.9L12.3 14.9L7.9 19.8H4.6Z" />
      </g>
    ),
  },
  deepseek: {
    label: 'DeepSeek',
    accent: '#4d6bfe',
    bg: 'linear-gradient(135deg, #4d6bfe 0%, #2a43d6 100%)',
    fg: '#ffffff',
    glyph: (
      <g fill="currentColor">
        <path d="M19.8 10.4c-.3-2.9-2.7-5-5.8-5-2.6 0-4.9 1.6-5.8 4-1.4-.4-2.8-1.4-3.7-2.6-.3 1.8.1 3.5 1.3 4.7-1.1.3-2.1 1-2.8 1.9 1.3.7 2.8.8 4.2.4 1.1 2.5 3.6 4.2 6.6 4.2 3.9 0 6.8-2.6 6.8-6.1 0-.5-.1-1-.8-1.5Z" />
        <circle cx="15.8" cy="10.2" r="1.15" fill="#2a43d6" />
      </g>
    ),
  },
  qwen: {
    label: 'Qwen',
    accent: '#615ced',
    bg: 'linear-gradient(135deg, #6b5cff 0%, #4338ca 100%)',
    fg: '#ffffff',
    glyph: (
      <g fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
        <polygon points="12,2.8 19.8,7.3 19.8,16.7 12,21.2 4.2,16.7 4.2,7.3" />
        <polygon points="12,6.4 16.8,9.2 16.8,14.8 12,17.6 7.2,14.8 7.2,9.2" fill="currentColor" fillOpacity="0.22" />
        <path d="M12 2.8v3.6M19.8 7.3l-3 1.9M19.8 16.7l-3-1.9M12 21.2v-3.6M4.2 16.7l3-1.9M4.2 7.3l3 1.9" />
      </g>
    ),
  },
  mistral: {
    label: 'Mistral AI',
    accent: '#ff7000',
    bg: 'linear-gradient(135deg, #27272a 0%, #111113 100%)',
    fg: '#ffffff',
    border: 'rgba(255, 160, 0, 0.28)',
    glyph: (
      <g>
        <rect x="3" y="4" width="3.2" height="3.2" fill="#ffd800" />
        <rect x="17.8" y="4" width="3.2" height="3.2" fill="#ffd800" />
        <rect x="3" y="7.2" width="6.4" height="3.2" fill="#ffaf00" />
        <rect x="14.6" y="7.2" width="6.4" height="3.2" fill="#ffaf00" />
        <rect x="3" y="10.4" width="18" height="3.2" fill="#ff8205" />
        <rect x="3" y="13.6" width="3.2" height="3.2" fill="#fa500f" />
        <rect x="10.4" y="13.6" width="3.2" height="3.2" fill="#fa500f" />
        <rect x="17.8" y="13.6" width="3.2" height="3.2" fill="#fa500f" />
        <rect x="3" y="16.8" width="6.4" height="3.2" fill="#e10500" />
        <rect x="14.6" y="16.8" width="6.4" height="3.2" fill="#e10500" />
      </g>
    ),
  },
  moonshot: {
    label: 'Moonshot Kimi',
    accent: '#38bdf8',
    bg: 'linear-gradient(135deg, #0f172a 0%, #1e293b 100%)',
    fg: '#ffffff',
    border: 'rgba(56, 189, 248, 0.28)',
    glyph: (
      <g>
        <path
          fill="currentColor"
          d="M15.4 4.1a7.9 7.9 0 1 0 4.5 13.7A6.5 6.5 0 0 1 15.4 4.1Z"
        />
        <circle cx="17.2" cy="7.6" r="2.1" fill="#38bdf8" />
      </g>
    ),
  },
  microsoft: {
    label: 'Microsoft',
    accent: '#00a4ef',
    bg: 'linear-gradient(135deg, #1e293b 0%, #0f172a 100%)',
    fg: '#ffffff',
    glyph: (
      <g>
        <rect x="3.5" y="3.5" width="7.7" height="7.7" rx="1" fill="#f25022" />
        <rect x="12.8" y="3.5" width="7.7" height="7.7" rx="1" fill="#7fba00" />
        <rect x="3.5" y="12.8" width="7.7" height="7.7" rx="1" fill="#00a4ef" />
        <rect x="12.8" y="12.8" width="7.7" height="7.7" rx="1" fill="#ffb900" />
      </g>
    ),
  },
  ollama: {
    label: 'Ollama',
    accent: '#18181b',
    bg: 'linear-gradient(135deg, #ffffff 0%, #e4e4e7 100%)',
    fg: '#111827',
    border: 'rgba(17, 24, 39, 0.18)',
    glyph: (
      <g fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <path
          fill="currentColor"
          fillOpacity="0.08"
          d="M8.1 9.3V4.8c0-1.1.8-1.9 1.6-1.9s1.6.9 1.6 2.1v2.6h1.4V5c0-1.2.8-2.1 1.6-2.1s1.6.8 1.6 1.9v4.5c1.8 1.1 2.8 3.1 2.8 5.4 0 3.5-2.8 6-6.7 6s-6.7-2.5-6.7-6c0-2.3 1-4.3 2.8-5.4Z"
        />
        <circle cx="9.6" cy="13.2" r="1.05" fill="currentColor" stroke="none" />
        <circle cx="14.4" cy="13.2" r="1.05" fill="currentColor" stroke="none" />
        <path d="M10.4 16.3c.7.6 2.5.6 3.2 0" />
      </g>
    ),
  },
  huggingface: {
    label: 'Hugging Face',
    accent: '#ffd21e',
    bg: 'linear-gradient(135deg, #ffd21e 0%, #f59e0b 100%)',
    fg: '#1c1917',
    glyph: (
      <g>
        <circle cx="12" cy="11.2" r="7.4" fill="none" stroke="currentColor" strokeWidth="1.7" />
        <path fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" d="M8.6 10c.5-.9 1.6-.9 2.1 0M13.3 10c.5-.9 1.6-.9 2.1 0" />
        <path fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" d="M8.7 13.1c.9 1.7 5.7 1.7 6.6 0" />
        <path fill="currentColor" d="M4.2 15.2c1.1-.7 2.4-.3 3.2.7l1.3 1.7c.5.7.2 1.7-.6 2l-1.9.7c-1 .4-2.1-.1-2.5-1.1l-.4-1.3c-.3-1 .1-2.1.9-2.7ZM19.8 15.2c-1.1-.7-2.4-.3-3.2.7l-1.3 1.7c-.5.7-.2 1.7.6 2l1.9.7c1 .4 2.1-.1 2.5-1.1l.4-1.3c.3-1-.1-2.1-.9-2.7Z" />
      </g>
    ),
  },
  omniroute: {
    label: 'OmniRoute',
    accent: '#06b6d4',
    bg: 'linear-gradient(135deg, #06b6d4 0%, #4f46e5 100%)',
    fg: '#ffffff',
    glyph: (
      <g fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="5.2" cy="12" r="2.1" fill="currentColor" stroke="none" />
        <circle cx="18.8" cy="5.8" r="2.1" fill="currentColor" stroke="none" />
        <circle cx="18.8" cy="12" r="2.1" fill="currentColor" stroke="none" />
        <circle cx="18.8" cy="18.2" r="2.1" fill="currentColor" stroke="none" />
        <path d="M7.3 12H16.6M7.1 11.2C10.5 11.2 11.6 5.8 16.6 5.8M7.1 12.8C10.5 12.8 11.6 18.2 16.6 18.2" />
      </g>
    ),
  },
  lmstudio: {
    label: 'LM Studio',
    accent: '#7c3aed',
    bg: 'linear-gradient(135deg, #6d28d9 0%, #4c1d95 100%)',
    fg: '#ffffff',
    glyph: (
      <g fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3.5" y="4.5" width="17" height="15" rx="3.2" />
        <path d="M7.2 9.2v5.6h3.2M12.6 14.8V9.2l2.1 3 2.1-3v5.6" />
      </g>
    ),
  },
  openrouter: {
    label: 'OpenRouter',
    accent: '#6366f1',
    bg: 'linear-gradient(135deg, #312e81 0%, #1e1b4b 100%)',
    fg: '#c7d2fe',
    glyph: (
      <g fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3.5 12h4.2c2.1 0 3.3-5.2 6.2-5.2h6.1" />
        <path d="M17.2 4.3 20.2 6.8 17.2 9.3" />
        <path d="M3.5 12h4.2c2.1 0 3.3 5.2 6.2 5.2h6.1" />
        <path d="M17.2 14.7 20.2 17.2 17.2 19.7" />
      </g>
    ),
  },
  groq: {
    label: 'Groq',
    accent: '#f55036',
    bg: 'linear-gradient(135deg, #f55036 0%, #c9331c 100%)',
    fg: '#ffffff',
    glyph: (
      <g fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="11.5" cy="11.2" r="5.5" />
        <path d="M17 11.2v4.8a4.3 4.3 0 0 1-4.3 4.3H9.5" />
        <path d="M12.2 8.8 10 11.5h2.7l-1.5 2.4" strokeWidth="1.6" />
      </g>
    ),
  },
  perplexity: {
    label: 'Perplexity',
    accent: '#20808d',
    bg: 'linear-gradient(135deg, #2292a1 0%, #134e5e 100%)',
    fg: '#ffffff',
    glyph: (
      <g fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
        <line x1="12" y1="3" x2="12" y2="21" />
        <path d="M6.2 4.8L12 9.8l5.8-5v6.4L12 15.8l-5.8-4.6V4.8Z" />
        <path d="M4.2 11.2h15.6v6.5L12 14.6l-7.8 3.1v-6.5Z" />
      </g>
    ),
  },
  nvidia: {
    label: 'NVIDIA',
    accent: '#76b900',
    bg: 'linear-gradient(135deg, #76b900 0%, #4e7d00 100%)',
    fg: '#ffffff',
    glyph: (
      <g fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 12c2.5-4.3 6.2-6.3 10.5-6.1 3.2.1 5.8 2 7.5 4.8-2.2 4.1-6 6.4-10.3 6.3-2.9-.1-5.5-1.6-7.7-5Z" />
        <path d="M10.4 12.1a2.3 2.3 0 1 0 3.7-1.8c-1.5-1.1-4.1-.7-5.1 1.2-1.1 2.1.2 4.6 2.8 4.8" />
        <circle cx="12.2" cy="11.8" r="1.2" fill="currentColor" stroke="none" />
      </g>
    ),
  },
  cohere: {
    label: 'Cohere',
    accent: '#39594d',
    bg: 'linear-gradient(135deg, #39594d 0%, #1f362d 100%)',
    fg: '#ffffff',
    glyph: (
      <g>
        <rect x="3.4" y="4.2" width="11.5" height="6.4" rx="3.2" fill="#d18ee2" />
        <rect x="9.1" y="13.4" width="11.5" height="6.4" rx="3.2" fill="#95e1d3" />
        <circle cx="17.8" cy="7.4" r="3.1" fill="#ff7759" />
        <circle cx="6.2" cy="16.6" r="2.8" fill="#fef3c7" />
      </g>
    ),
  },
  localai: {
    label: 'LocalAI',
    accent: '#0d9488',
    bg: 'linear-gradient(135deg, #0d9488 0%, #0f5f5a 100%)',
    fg: '#ffffff',
    glyph: (
      <g fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <rect x="5" y="5" width="14" height="14" rx="2.6" />
        <path d="M9 2.5v2.5M15 2.5v2.5M9 19v2.5M15 19v2.5M2.5 9H5M2.5 15H5M19 9h2.5M19 15h2.5" />
        <path d="M12.6 8.3 9.8 12.2h2.4l-.8 3.5 2.8-3.9h-2.4l.8-3.5Z" fill="currentColor" stroke="none" />
      </g>
    ),
  },

  // ── Apps & Connectors ──────────────────────────────────────────────────────
  github: {
    label: 'GitHub',
    accent: '#24292f',
    bg: 'linear-gradient(135deg, #2b3137 0%, #111317 100%)',
    fg: '#ffffff',
    border: 'rgba(255, 255, 255, 0.2)',
    glyph: (
      <path
        fill="currentColor"
        d="M12 2.4a9.6 9.6 0 0 0-3.04 18.7c.48.09.66-.21.66-.46v-1.63c-2.68.58-3.25-1.15-3.25-1.15-.44-1.11-1.07-1.41-1.07-1.41-.88-.6.07-.59.07-.59.97.07 1.48 1 1.48 1 .86 1.47 2.26 1.05 2.81.8.09-.62.34-1.05.61-1.29-2.14-.24-4.39-1.07-4.39-4.76 0-1.05.38-1.91.99-2.59-.1-.24-.43-1.22.09-2.55 0 0 .81-.26 2.64.99a9.2 9.2 0 0 1 4.82 0c1.83-1.25 2.64-.99 2.64-.99.52 1.33.19 2.31.09 2.55.62.68.99 1.54.99 2.59 0 3.7-2.25 4.52-4.4 4.75.35.3.66.89.66 1.8v2.66c0 .26.18.56.66.46A9.6 9.6 0 0 0 12 2.4Z"
      />
    ),
  },
  notion: {
    label: 'Notion',
    accent: '#18181b',
    bg: 'linear-gradient(135deg, #ffffff 0%, #f1f5f9 100%)',
    fg: '#111827',
    border: 'rgba(17, 24, 39, 0.18)',
    glyph: (
      <g fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
        <path d="M5.2 6.2 14.8 4.4l4 2.5v11.6l-9.8 1.5-3.8-2.4V6.2Z" />
        <path d="M5.2 6.2 9 8.6l9.8-1.7M9 8.6V20" strokeWidth="1.35" />
        <path d="M11.6 17V11l4.4 5.2v-5.7" strokeWidth="1.75" strokeLinecap="round" />
      </g>
    ),
  },
  slack: {
    label: 'Slack',
    accent: '#4a154b',
    bg: 'linear-gradient(135deg, #4a154b 0%, #2c0b2e 100%)',
    fg: '#ffffff',
    glyph: (
      <g>
        <rect x="9.6" y="3.2" width="2.7" height="7.1" rx="1.35" fill="#36c5f0" />
        <circle cx="7.4" cy="8.9" r="1.35" fill="#36c5f0" />
        <rect x="13.7" y="9.6" width="7.1" height="2.7" rx="1.35" fill="#2eb67d" />
        <circle cx="15.1" cy="7.4" r="1.35" fill="#2eb67d" />
        <rect x="11.7" y="13.7" width="2.7" height="7.1" rx="1.35" fill="#ecb22e" />
        <circle cx="16.6" cy="15.1" r="1.35" fill="#ecb22e" />
        <rect x="3.2" y="11.7" width="7.1" height="2.7" rx="1.35" fill="#e01e5a" />
        <circle cx="8.9" cy="16.6" r="1.35" fill="#e01e5a" />
      </g>
    ),
  },
  discord: {
    label: 'Discord',
    accent: '#5865f2',
    bg: 'linear-gradient(135deg, #5865f2 0%, #434ec8 100%)',
    fg: '#ffffff',
    glyph: (
      <g>
        <path
          fill="currentColor"
          d="M18.6 6.2a13.4 13.4 0 0 0-3.3-1l-.4.8a12 12 0 0 0-5.8 0l-.4-.8a13.4 13.4 0 0 0-3.3 1C3.3 9.3 2.7 12.3 3 15.3a13.5 13.5 0 0 0 4.1 2.1l.9-1.4a8.8 8.8 0 0 1-1.4-.7l.3-.2a9.6 9.6 0 0 0 10.2 0l.3.2c-.5.3-.9.5-1.4.7l.9 1.4a13.5 13.5 0 0 0 4.1-2.1c.4-3.5-.6-6.5-2.4-9.1Z"
        />
        <circle cx="9.2" cy="12.2" r="1.45" fill="#4752c4" />
        <circle cx="14.8" cy="12.2" r="1.45" fill="#4752c4" />
      </g>
    ),
  },
  linear: {
    label: 'Linear',
    accent: '#5e6ad2',
    bg: 'linear-gradient(135deg, #5e6ad2 0%, #3d48a8 100%)',
    fg: '#ffffff',
    glyph: (
      <g fill="currentColor">
        <path d="M12 3a9 9 0 1 1-9 9 9 9 0 0 1 9-9Zm0 1.8a7.2 7.2 0 0 0-6.2 3.5l9.9 9.9A7.2 7.2 0 0 0 12 4.8ZM4.9 10.7a7.2 7.2 0 0 0 8.4 8.4l-8.4-8.4Zm-.1 2.7a7.2 7.2 0 0 0 5.8 5.8l-5.8-5.8Z" />
      </g>
    ),
  },
  jira: {
    label: 'Jira',
    accent: '#2684ff',
    bg: 'linear-gradient(135deg, #2684ff 0%, #0052cc 100%)',
    fg: '#ffffff',
    glyph: (
      <g fill="currentColor">
        <path d="M19.8 4.2H11.5a3.7 3.7 0 0 0 3.7 3.7h1.5v1.4a3.7 3.7 0 0 0 3.7 3.7V4.8a.6.6 0 0 0-.6-.6Z" />
        <path d="M15.6 8.4H7.3A3.7 3.7 0 0 0 11 12.1h1.5v1.4a3.7 3.7 0 0 0 3.7 3.7V9a.6.6 0 0 0-.6-.6Z" opacity="0.86" />
        <path d="M11.4 12.6H3.8a3.4 3.4 0 0 0 3.4 3.4h1.3v1.3a3.4 3.4 0 0 0 3.4 3.4v-7.5a.6.6 0 0 0-.5-.6Z" opacity="0.72" />
      </g>
    ),
  },
  figma: {
    label: 'Figma',
    accent: '#a259ff',
    bg: 'linear-gradient(135deg, #27272a 0%, #141416 100%)',
    fg: '#ffffff',
    glyph: (
      <g>
        <path fill="#f24e1e" d="M8.5 3h3.5v6H8.5a3 3 0 1 1 0-6Z" />
        <path fill="#ff7262" d="M12 3h3.5a3 3 0 1 1 0 6H12V3Z" />
        <path fill="#a259ff" d="M8.5 9H12v6H8.5a3 3 0 1 1 0-6Z" />
        <circle cx="15" cy="12" r="3" fill="#1abcfe" />
        <path fill="#0acf83" d="M8.5 15H12v3a3 3 0 1 1-3.5-3Z" />
      </g>
    ),
  },
  canva: {
    label: 'Canva',
    accent: '#00c4cc',
    bg: 'linear-gradient(135deg, #00c4cc 0%, #7d2ae8 100%)',
    fg: '#ffffff',
    glyph: (
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        d="M17.2 8.2C16.1 6.2 14.2 5.2 12 5.2 8.1 5.2 5.4 8.4 5.4 12.2c0 3.7 2.5 6.6 6.2 6.6 2.5 0 4.6-1.2 5.9-3.3"
      />
    ),
  },
  runway: {
    label: 'Runway',
    accent: '#e4e4e7',
    bg: 'linear-gradient(135deg, #262626 0%, #0a0a0a 100%)',
    fg: '#ffffff',
    border: 'rgba(255, 255, 255, 0.2)',
    glyph: (
      <g fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6.5 19V5h6.1a4 4 0 0 1 0 8H6.5" />
        <path d="M12.2 13 17.8 19" />
        <circle cx="17.5" cy="6.2" r="1.4" fill="currentColor" stroke="none" />
      </g>
    ),
  },
  elevenlabs: {
    label: 'ElevenLabs',
    accent: '#f4f4f5',
    bg: 'linear-gradient(135deg, #27272a 0%, #09090b 100%)',
    fg: '#ffffff',
    border: 'rgba(255, 255, 255, 0.22)',
    glyph: (
      <g fill="currentColor">
        <rect x="6.5" y="4.2" width="3.8" height="15.6" rx="1.2" />
        <rect x="13.7" y="4.2" width="3.8" height="15.6" rx="1.2" />
      </g>
    ),
  },
  blender: {
    label: 'Blender',
    accent: '#ea7600',
    bg: 'linear-gradient(135deg, #1e293b 0%, #0f172a 100%)',
    fg: '#ea7600',
    glyph: (
      <g>
        <path
          fill="none"
          stroke="#ea7600"
          strokeWidth="2.3"
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M11.4 5.2 16.4 9.1M4.2 10.6h8.2M6.2 17.5l4.4-3.7"
        />
        <circle cx="13.8" cy="13.2" r="5.2" fill="none" stroke="#ea7600" strokeWidth="2.3" />
        <circle cx="13.8" cy="13.2" r="2.2" fill="#38bdf8" />
      </g>
    ),
  },
  webflow: {
    label: 'Webflow',
    accent: '#146ef5',
    bg: 'linear-gradient(135deg, #146ef5 0%, #0b4dc2 100%)',
    fg: '#ffffff',
    glyph: (
      <path
        fill="currentColor"
        d="M21 6.5 16.2 18h-3.4l2-5.4h-.1c-1.3 2.4-3.2 4.3-5.9 5.4H5.3L8.2 11H5.1L3 6.5h4.3l1.1 3.7h.1l1.7-3.7h3.2l1.1 3.8h.1l1.9-3.8H21Z"
      />
    ),
  },
  stripe: {
    label: 'Stripe',
    accent: '#635bff',
    bg: 'linear-gradient(135deg, #635bff 0%, #4840d6 100%)',
    fg: '#ffffff',
    glyph: (
      <path
        fill="currentColor"
        d="M11.3 9.1c0-.8.7-1.1 1.8-1.1 1.6 0 3.5.5 5 1.3V5.4C16.5 4.7 14.9 4.3 13 4.3c-3.8 0-6.3 2-6.3 5.2 0 5.1 7 4.3 7 6.5 0 .9-.8 1.2-2 1.2-1.8 0-4-.7-5.7-1.7v4c1.9.8 3.8 1.2 5.7 1.2 3.9 0 6.6-1.9 6.6-5.2 0-5.5-7-4.5-7-6.4Z"
      />
    ),
  },
  supabase: {
    label: 'Supabase',
    accent: '#3ecf8e',
    bg: 'linear-gradient(135deg, #111827 0%, #090d16 100%)',
    fg: '#3ecf8e',
    glyph: (
      <g>
        <path fill="#3ecf8e" d="M13.3 20.6c-.5.7-1.6.3-1.6-.5V13h7.1c1 0 1.6 1.2 1 2l-6.5 5.6Z" />
        <path fill="#24b47e" d="M10.7 3.4c.5-.7 1.6-.3 1.6.5V11H5.2c-1 0-1.6-1.2-1-2l6.5-5.6Z" />
      </g>
    ),
  },
  postgres: {
    label: 'PostgreSQL',
    accent: '#336791',
    bg: 'linear-gradient(135deg, #3b78ab 0%, #244d70 100%)',
    fg: '#ffffff',
    glyph: (
      <g fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <path d="M7.8 6.4C5.4 6.6 4 8.7 4.2 11.4c.2 2.4 1.4 4.2 3 4.6" />
        <path d="M16.2 6.4c2.4.2 3.8 2.3 3.6 5-.2 2.4-1.4 4.2-3 4.6" />
        <path d="M7.5 9.5c0-3 2-5.1 4.5-5.1s4.5 2.1 4.5 5.1c0 2.5-1.1 4.6-2.8 5.5v3.2c0 1.1-.8 1.9-1.8 1.9-1 0-1.7-.7-1.7-1.6v-3.5C8.6 14.1 7.5 12 7.5 9.5Z" />
        <circle cx="10.4" cy="9.5" r="0.85" fill="currentColor" stroke="none" />
        <circle cx="13.6" cy="9.5" r="0.85" fill="currentColor" stroke="none" />
      </g>
    ),
  },
  sqlite: {
    label: 'SQLite',
    accent: '#0f80cc',
    bg: 'linear-gradient(135deg, #0f80cc 0%, #003b57 100%)',
    fg: '#ffffff',
    glyph: (
      <g fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <ellipse cx="10.5" cy="6.6" rx="5.5" ry="2.2" />
        <path d="M5 6.6v9.8c0 1.2 2.5 2.2 5.5 2.2 1.2 0 2.3-.2 3.2-.5" />
        <path d="M5 11.5c0 1.2 2.5 2.2 5.5 2.2" />
        <path d="M19.8 5.4c-3.8 1.2-6.1 5.1-6.2 10.6 2.9-1 5.1-3.3 6.2-6.8" fill="currentColor" fillOpacity="0.22" />
      </g>
    ),
  },
  docker: {
    label: 'Docker',
    accent: '#2496ed',
    bg: 'linear-gradient(135deg, #2496ed 0%, #0b74c9 100%)',
    fg: '#ffffff',
    glyph: (
      <g fill="currentColor">
        <rect x="6" y="9.2" width="2.4" height="2.2" rx="0.4" />
        <rect x="9" y="9.2" width="2.4" height="2.2" rx="0.4" />
        <rect x="12" y="9.2" width="2.4" height="2.2" rx="0.4" />
        <rect x="9" y="6.4" width="2.4" height="2.2" rx="0.4" />
        <rect x="12" y="6.4" width="2.4" height="2.2" rx="0.4" />
        <path d="M21 12.2c-.8-.5-2-.6-2.9-.3-.2-1-.9-1.8-1.7-2.3-.5.8-.7 1.9-.3 2.9-.5.3-1.3.5-2.1.5H3.3c-.3 2.4.7 5.5 3.6 6.4 3.5 1.1 7.8.4 10.2-2.6 1.1-1.3 1.8-2.6 2.3-3.7.7.1 1.3-.1 1.6-.9Z" />
      </g>
    ),
  },
  vercel: {
    label: 'Vercel',
    accent: '#ffffff',
    bg: 'linear-gradient(135deg, #27272a 0%, #000000 100%)',
    fg: '#ffffff',
    border: 'rgba(255, 255, 255, 0.22)',
    glyph: <polygon fill="currentColor" points="12,4.4 20.6,19.2 3.4,19.2" />,
  },
  cloudflare: {
    label: 'Cloudflare',
    accent: '#f38020',
    bg: 'linear-gradient(135deg, #292524 0%, #141210 100%)',
    fg: '#f38020',
    glyph: (
      <g>
        <path fill="#f38020" d="M16.9 17.5H6.1a3.4 3.4 0 0 1-.4-6.8A4.8 4.8 0 0 1 15 9.4a3.6 3.6 0 0 1 2.7 1.7 3.2 3.2 0 0 1-.8 6.4Z" />
        <path fill="#faad3f" d="M17.2 12.2a2.9 2.9 0 0 1 3.7 2.8c0 1.4-1.1 2.5-2.5 2.5h-2.1l.9-5.3Z" />
      </g>
    ),
  },
  aws: {
    label: 'AWS',
    accent: '#ff9900',
    bg: 'linear-gradient(135deg, #232f3e 0%, #131a22 100%)',
    fg: '#ffffff',
    glyph: (
      <g fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path stroke="currentColor" strokeWidth="1.7" d="M12 4.2 18.2 7.5v5.1L12 15.8 5.8 12.6V7.5L12 4.2Z" />
        <path stroke="currentColor" strokeWidth="1.4" d="M5.8 7.5 12 10.7l6.2-3.2M12 10.7v5.1" />
        <path stroke="#ff9900" strokeWidth="1.9" d="M4.8 17.2c4.4 2.4 9.8 2.4 14.1.1" />
        <path stroke="#ff9900" strokeWidth="1.8" d="M16.8 16.5l2.5.6-.8 2.4" />
      </g>
    ),
  },
  gdrive: {
    label: 'Google Drive',
    accent: '#00ac47',
    bg: 'linear-gradient(135deg, #1e293b 0%, #0f172a 100%)',
    fg: '#ffffff',
    glyph: (
      <g>
        <polygon fill="#00ac47" points="8.6,4.2 12.2,10.4 6.6,19.8 3,13.6" />
        <polygon fill="#ffba00" points="15.4,4.2 8.6,4.2 14.2,13.6 21,13.6" />
        <polygon fill="#0066da" points="21,13.6 17.4,19.8 6.6,19.8 10.2,13.6" />
      </g>
    ),
  },
  gmail: {
    label: 'Gmail',
    accent: '#ea4335',
    bg: 'linear-gradient(135deg, #ffffff 0%, #f1f5f9 100%)',
    fg: '#ea4335',
    border: 'rgba(15, 23, 42, 0.14)',
    glyph: (
      <g fill="none" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
        <path stroke="#4285f4" d="M4.6 17.6V8.4" />
        <path stroke="#34a853" d="M19.4 17.6V8.4" />
        <path stroke="#ea4335" d="M4.6 8.4 12 13.7l7.4-5.3" />
        <path stroke="#fbbc05" d="M19.4 8.4c0-1.2-1.3-1.8-2.2-1.1L12 11.1" />
        <path stroke="#c5221f" d="M4.6 8.4c0-1.2 1.3-1.8 2.2-1.1L12 11.1" />
      </g>
    ),
  },
  gcalendar: {
    label: 'Google Calendar',
    accent: '#4285f4',
    bg: 'linear-gradient(135deg, #ffffff 0%, #f1f5f9 100%)',
    fg: '#1a73e8',
    border: 'rgba(15, 23, 42, 0.14)',
    glyph: (
      <g>
        <rect x="4" y="4" width="16" height="16" rx="2.6" fill="none" stroke="#4285f4" strokeWidth="2" />
        <path d="M15.5 20H18a2 2 0 0 0 2-2v-2.5" fill="none" stroke="#ea4335" strokeWidth="2.1" />
        <path d="M4 15.5V18a2 2 0 0 0 2 2h9.5" fill="none" stroke="#34a853" strokeWidth="2.1" />
        <path d="M15.5 4H18a2 2 0 0 1 2 2v9.5" fill="none" stroke="#fbbc05" strokeWidth="2.1" />
        <text
          x="12"
          y="13.2"
          textAnchor="middle"
          dominantBaseline="central"
          fontSize="7.6"
          fontWeight="700"
          fill="#1a73e8"
          fontFamily="system-ui, sans-serif"
        >
          31
        </text>
      </g>
    ),
  },
  todoist: {
    label: 'Todoist',
    accent: '#e44332',
    bg: 'linear-gradient(135deg, #e44332 0%, #c12e1f 100%)',
    fg: '#ffffff',
    glyph: (
      <g fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4.2 8.2 9.4 11.2 19.6 5.4" />
        <path d="M4.2 12.6 9.4 15.6 19.6 9.8" />
        <path d="M4.2 17 9.4 20 19.6 14.2" />
      </g>
    ),
  },
  evernote: {
    label: 'Evernote',
    accent: '#00a82d',
    bg: 'linear-gradient(135deg, #00b833 0%, #008222 100%)',
    fg: '#ffffff',
    glyph: (
      <g fill="currentColor">
        <path d="M9.4 4.2 5.4 8.2h3.2c.5 0 .8-.3.8-.8V4.2ZM11 4.2v3.6c0 1.2-1 2.1-2.2 2.1H5.2v5.4c0 1.9 1.4 3.4 3.3 3.4h2.6v-2c0-.9.7-1.6 1.6-1.6.8 0 1.4.6 1.4 1.4 0 .6-.4 1-.9 1.1v1.7c2.9-.2 5.4-2.2 5.4-5.7V8.4c0-2.5-1.8-4.2-4.6-4.2H11Z" />
        <circle cx="14.2" cy="10.2" r="1.05" fill="#008222" />
      </g>
    ),
  },
  zapier: {
    label: 'Zapier',
    accent: '#ff4f00',
    bg: 'linear-gradient(135deg, #ff4f00 0%, #d63c00 100%)',
    fg: '#ffffff',
    glyph: (
      <g stroke="currentColor" strokeWidth="2.1" strokeLinecap="round">
        <line x1="12" y1="3.4" x2="12" y2="9" />
        <line x1="12" y1="15" x2="12" y2="20.6" />
        <line x1="3.4" y1="12" x2="9" y2="12" />
        <line x1="15" y1="12" x2="20.6" y2="12" />
        <line x1="5.9" y1="5.9" x2="9.8" y2="9.8" />
        <line x1="14.2" y1="14.2" x2="18.1" y2="18.1" />
        <line x1="18.1" y1="5.9" x2="14.2" y2="9.8" />
        <line x1="9.8" y1="14.2" x2="5.9" y2="18.1" />
      </g>
    ),
  },
  fireflies: {
    label: 'Fireflies',
    accent: '#ec4899',
    bg: 'linear-gradient(135deg, #7c3aed 0%, #ec4899 100%)',
    fg: '#ffffff',
    glyph: (
      <g fill="currentColor">
        <circle cx="12" cy="8.2" r="2.6" />
        <path d="M11 11.4 4.4 7.8c-.5 3.6 1.5 6.8 5.2 7.5L11 11.4ZM13 11.4l6.6-3.6c.5 3.6-1.5 6.8-5.2 7.5L13 11.4Z" opacity="0.92" />
        <path d="M12 13.4c-1.5 0-2.7 1.3-2.7 3 0 1.8 1.2 3.3 2.7 3.3s2.7-1.5 2.7-3.3c0-1.7-1.2-3-2.7-3Z" opacity="0.85" />
      </g>
    ),
  },
  playwright: {
    label: 'Browser',
    accent: '#2ead33',
    bg: 'linear-gradient(135deg, #16212c 0%, #0f172a 100%)',
    fg: '#ffffff',
    glyph: (
      <g>
        <path
          fill="#e2574c"
          d="M4.2 6.8c2.6-1.1 5.5-1.1 8 0-.4 4.8-2.3 8.1-5.1 8.8-2.6-.7-3.6-4.1-2.9-8.8Z"
        />
        <path
          fill="#45ba4b"
          d="M11 7.6c3.2-1.2 6.5-1.2 9.4 0-.4 5.7-2.6 9.8-6 10.6-3.1-.8-4.2-4.8-3.4-10.6Z"
        />
        <circle cx="13.8" cy="11.2" r="0.95" fill="#0f172a" />
        <circle cx="17.2" cy="11.2" r="0.95" fill="#0f172a" />
        <path fill="none" stroke="#0f172a" strokeWidth="1.35" strokeLinecap="round" d="M13.5 14c1 1.1 3 1.1 4 0" />
      </g>
    ),
  },
  obsidian: {
    label: 'Obsidian',
    accent: '#a855f7',
    bg: 'linear-gradient(135deg, #4c1d95 0%, #1e1b4b 100%)',
    fg: '#e9d5ff',
    glyph: (
      <g>
        <polygon fill="#c084fc" points="14.4,3.2 8.2,7.2 12.6,13.4 18.2,9.8" />
        <polygon fill="#a855f7" points="8.2,7.2 5.8,14.8 12.6,13.4" />
        <polygon fill="#7e22ce" points="5.8,14.8 11.4,20.8 12.6,13.4" />
        <polygon fill="#e9d5ff" points="18.2,9.8 12.6,13.4 11.4,20.8 17.6,16.8" />
      </g>
    ),
  },
  filesystem: {
    label: 'Documents',
    accent: '#2563eb',
    bg: 'linear-gradient(135deg, #38bdf8 0%, #2563eb 100%)',
    fg: '#ffffff',
    glyph: (
      <g fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path
          fill="currentColor"
          fillOpacity="0.18"
          d="M3.5 7.4a2 2 0 0 1 2-2h4.2l1.8 2h7a2 2 0 0 1 2 2v7.2a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V7.4Z"
        />
        <line x1="8" y1="12.6" x2="16" y2="12.6" />
        <line x1="8" y1="15.4" x2="13.2" y2="15.4" />
      </g>
    ),
  },
  memory: {
    label: 'Knowledge Graph',
    accent: '#8b5cf6',
    bg: 'linear-gradient(135deg, #8b5cf6 0%, #06b6d4 100%)',
    fg: '#ffffff',
    glyph: (
      <g fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
        <line x1="12" y1="12" x2="6.2" y2="6.6" />
        <line x1="12" y1="12" x2="18.2" y2="6.8" />
        <line x1="12" y1="12" x2="6.6" y2="17.8" />
        <line x1="12" y1="12" x2="17.8" y2="17.6" />
        <circle cx="12" cy="12" r="2.7" fill="currentColor" stroke="none" />
        <circle cx="6.2" cy="6.6" r="1.9" fill="currentColor" stroke="none" />
        <circle cx="18.2" cy="6.8" r="1.9" fill="currentColor" stroke="none" />
        <circle cx="6.6" cy="17.8" r="1.9" fill="currentColor" stroke="none" />
        <circle cx="17.8" cy="17.6" r="1.9" fill="currentColor" stroke="none" />
      </g>
    ),
  },
  time: {
    label: 'Time Zones',
    accent: '#0ea5e9',
    bg: 'linear-gradient(135deg, #0ea5e9 0%, #6366f1 100%)',
    fg: '#ffffff',
    glyph: (
      <g fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="8.2" />
        <ellipse cx="12" cy="12" rx="3.8" ry="8.2" strokeWidth="1.2" opacity="0.55" />
        <path d="M12 7.2V12l3.4 2" />
      </g>
    ),
  },
};

const SPECIFIC_MATCHERS: ReadonlyArray<readonly [CatalogBrandKey, RegExp]> = [
  // Google Workspace apps MUST precede generic 'google'
  ['gdrive', /\bgdrive\b|\bgoogle\s+drive\b/i],
  ['gmail', /\bgmail\b|\bgoogle\s+mail\b/i],
  ['gcalendar', /\bgcalendar\b|\bgoogle\s+calendar\b/i],

  // AI Companies & Models (most specific prefixes first)
  ['deepseek', /deepseek/i],
  ['openai', /\bopenai\b|\bchatgpt\b|(?:^|[^a-z])gpt(?:[-_\s]?\d|[-_\s]?oss|\b)|(?:^|[^a-z])o[134](?:[-_\s]?(?:mini|pro|preview|high))(?:\b|$)|\bdall[- ]?e\b|\bwhisper\b|\bcodex\b/i],
  ['anthropic', /\banthropic\b|\bclaude\b|\bsonnet\b|\bopus\b|\bhaiku\b/i],
  ['google', /\bgoogle\b|\bdeepmind\b|\bgemini\b|(?:^|[^a-z])gemma/i],
  ['meta', /\bmeta\b|\bcode\s*llama\b|(?:^|[^a-z])llama(?!\.cpp\b|-server\b)/i],
  ['xai', /\bxai\b|\bx\.ai\b|(?:^|[^a-z])grok|(?:^|[\s/])x(?:[\s/]|$)/i],
  ['qwen', /\balibaba\b|\btongyi\b|(?:^|[^a-z])qwen|(?:^|[^a-z])qwq\b/i],
  ['mistral', /\b(?:mistral|mixtral|codestral|devstral|pixtral|ministral)/i],
  ['moonshot', /\bmoonshot\b|\bkimi\b/i],
  ['microsoft', /\bmicrosoft\b|\bvs\s*code\b|\bvisual\s+studio\b|\bazure\b|(?:^|[^a-z])phi[-_\s]?\d/i],
  ['groq', /\bgroq\b/i],
  ['perplexity', /\bperplexity\b|\bsonar[-_\s]?(?:pro|reasoning|deep)\b/i],
  ['nvidia', /\bnvidia\b|\bnemotron\b/i],
  ['cohere', /\bcohere\b|\bcommand[-_\s]?[ra]\b/i],

  // Apps & Connectors
  ['github', /\bgithub\b|\boctocat\b/i],
  ['notion', /\bnotion\b/i],
  ['slack', /\bslack\b/i],
  ['discord', /\bdiscord\b/i],
  ['linear', /\blinear\b/i],
  ['jira', /\bjira\b|\batlassian\b/i],
  ['figma', /\bfigma\b/i],
  ['canva', /\bcanva\b/i],
  ['runway', /\brunway(?:ml)?\b/i],
  ['elevenlabs', /\beleven\s*labs\b|\b11labs\b/i],
  ['blender', /\bblender\b/i],
  ['webflow', /\bwebflow\b/i],
  ['stripe', /\bstripe\b/i],
  ['supabase', /\bsupabase\b/i],
  ['postgres', /\bpostgres(?:ql)?\b|\bpgvector\b/i],
  ['sqlite', /\bsqlite\b|\blibsql\b/i],
  ['docker', /\bdocker\b/i],
  ['vercel', /\bvercel\b/i],
  ['cloudflare', /\bcloudflare\b/i],
  ['aws', /\baws\b|\bamazon\s+web\s+services\b/i],
  ['todoist', /\btodoist\b/i],
  ['evernote', /\bevernote\b/i],
  ['zapier', /\bzapier\b/i],
  ['fireflies', /\bfireflies\b/i],
  ['playwright', /\bplaywright\b|\bbrowser\b|\bpage\s+checker\b|\bchrome[- ]devtools\b/i],
  ['obsidian', /\bobsidian\b/i],
  ['filesystem', /\bfilesystem\b|\bfile\s*system\b|\bdocuments\b|\blocal\s+files\b/i],
  ['memory', /\bknowledge\s+graph\b|\bmemory\b/i],
  ['time', /\btime\s*zones?\b|\bworld\s*clock\b|\bmcp-server-time\b|^time$/i],
];

// Host/runtime hubs are checked after specific model makers so that e.g.
// resolveBrandKey('ollama', 'Llama 3.3 70B') resolves to 'meta', while
// resolveBrandKey('ollama') or resolveBrandKey('OmniRoute') resolves to the hub itself.
const HUB_MATCHERS: ReadonlyArray<readonly [CatalogBrandKey, RegExp]> = [
  ['omniroute', /\bomniroute\b|\bomni-route\b/i],
  ['ollama', /\bollama\b/i],
  ['huggingface', /\bhugging\s*face\b|\bhf\.co\b|\bhf\b/i],
  ['lmstudio', /\blm\s*-?\s*studio\b/i],
  ['openrouter', /\bopen\s*-?\s*router\b/i],
  ['localai', /\blocal\s*ai\b|\bvllm\b|\bllama\.cpp\b|\bllama-server\b/i],
];

function matchInList(
  value: string,
  matchers: ReadonlyArray<readonly [CatalogBrandKey, RegExp]>,
): CatalogBrandKey | null {
  if (!value) return null;
  for (const [key, pattern] of matchers) {
    if (pattern.test(value)) return key;
  }
  return null;
}

/**
 * Resolves a model provider, model name, app, plugin, or connector label
 * to its canonical BrandKey, or `'fallback'` for custom/unknown items.
 */
export function resolveBrandKey(nameOrId: string, hint?: string): BrandKey {
  const primary = (nameOrId ?? '').trim();
  const secondary = (hint ?? '').trim();

  if (!primary && !secondary) return 'fallback';

  // Exact direct catalog key lookup for non-hub keys first
  const primaryLower = primary.toLowerCase();
  if (
    primaryLower in BRAND_CATALOG &&
    primaryLower !== 'ollama' &&
    primaryLower !== 'huggingface' &&
    primaryLower !== 'omniroute' &&
    primaryLower !== 'lmstudio' &&
    primaryLower !== 'openrouter' &&
    primaryLower !== 'localai'
  ) {
    return primaryLower as CatalogBrandKey;
  }

  return (
    matchInList(primary, SPECIFIC_MATCHERS) ??
    matchInList(secondary, SPECIFIC_MATCHERS) ??
    matchInList(primary, HUB_MATCHERS) ??
    matchInList(secondary, HUB_MATCHERS) ??
    'fallback'
  );
}

const FALLBACK_PALETTES: ReadonlyArray<readonly [string, string, string]> = [
  ['#6366f1', '#06b6d4', '#818cf8'],
  ['#8b5cf6', '#ec4899', '#c084fc'],
  ['#0ea5e9', '#10b981', '#38bdf8'],
  ['#f59e0b', '#ef4444', '#fbbf24'],
  ['#14b8a6', '#3b82f6', '#2dd4bf'],
  ['#a855f7', '#6366f1', '#c084fc'],
  ['#ec4899', '#f97316', '#f472b6'],
  ['#22c55e', '#0ea5e9', '#4ade80'],
];

function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function extractInitials(label: string): string {
  const cleaned = label.replace(/[^a-zA-Z0-9\s/-]+/g, ' ').trim();
  if (!cleaned) return 'AI';
  const words = cleaned.split(/[\s/-]+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  const single = words[0];
  return single.slice(0, 2).toUpperCase();
}

/** Deterministically computes a futuristic gradient monogram badge for any custom item. */
export function computeFallbackBrand(nameOrId: string): FallbackBrandStyle {
  const seed = (nameOrId || 'U1').trim();
  const h = hashString(seed.toLowerCase());
  const paletteIndex = h % FALLBACK_PALETTES.length;
  const [from, to, accent] = FALLBACK_PALETTES[paletteIndex];
  return {
    initials: extractInitials(seed),
    from,
    to,
    accent,
    gradId: `brand-grad-fallback-${paletteIndex}`,
  };
}

/** Crisp inline SVG brand badge for AI providers, models, apps, connectors, plugins, and skills. */
export function BrandLogo({ id, name, size = 22, className }: BrandLogoProps) {
  // The company's real logo comes first, from the app's own logo files.
  if (brandOf(name, id)) {
    return (
      <span className={`brand-tile${className ? ` ${className}` : ''}`} style={{ width: size, height: size, flexShrink: 0 }}>
        <BrandIcon of={[name, id]} size={Math.round(size * 0.72)} />
      </span>
    );
  }
  const primary = id ?? name ?? '';
  const brandKey = resolveBrandKey(primary, name);
  const radius = Math.max(5, Math.round(size * 0.27));
  const cls = `brand-logo brand-logo--${brandKey}${className ? ` ${className}` : ''}`;

  if (brandKey === 'fallback') {
    const fallback = computeFallbackBrand(name || id || 'AI');
    return (
      <span
        className={cls}
        aria-hidden="true"
        data-brand="fallback"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: size,
          height: size,
          minWidth: size,
          minHeight: size,
          borderRadius: radius,
          flexShrink: 0,
          overflow: 'hidden',
          verticalAlign: 'middle',
          boxShadow: 'inset 0 0 0 1px rgba(255, 255, 255, 0.2), 0 1px 2px rgba(0, 0, 0, 0.2)',
        }}
      >
        <svg viewBox="0 0 24 24" width={size} height={size} style={{ display: 'block' }}>
          <defs>
            <linearGradient id={fallback.gradId} x1="0" y1="0" x2="24" y2="24" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor={fallback.from} />
              <stop offset="100%" stopColor={fallback.to} />
            </linearGradient>
          </defs>
          <rect x="0" y="0" width="24" height="24" fill={`url(#${fallback.gradId})`} />
          <path d="M0 0h24v10C17 13 7 13 0 10V0Z" fill="#ffffff" fillOpacity="0.14" />
          <text
            x="12"
            y="12.6"
            textAnchor="middle"
            dominantBaseline="central"
            fill="#ffffff"
            fontSize={fallback.initials.length > 1 ? '9.8' : '11.5'}
            fontWeight="700"
            letterSpacing="-0.03em"
            fontFamily="-apple-system, BlinkMacSystemFont, 'Geist Variable', system-ui, sans-serif"
          >
            {fallback.initials}
          </text>
        </svg>
      </span>
    );
  }

  const spec = BRAND_CATALOG[brandKey];
  const glyphSize = Math.max(12, Math.round(size * 0.72));

  return (
    <span
      className={cls}
      aria-hidden="true"
      data-brand={brandKey}
      title={spec.label}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: size,
        height: size,
        minWidth: size,
        minHeight: size,
        borderRadius: radius,
        background: spec.bg,
        color: spec.fg,
        flexShrink: 0,
        overflow: 'hidden',
        verticalAlign: 'middle',
        boxShadow: `inset 0 0 0 1px ${spec.border ?? 'rgba(255, 255, 255, 0.16)'}, 0 1px 2px rgba(0, 0, 0, 0.18)`,
      }}
    >
      <svg viewBox="0 0 24 24" width={glyphSize} height={glyphSize} style={{ display: 'block' }}>
        {spec.glyph}
      </svg>
    </span>
  );
}
