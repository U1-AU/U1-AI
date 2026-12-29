export type SupportedRegion = 'AU' | 'US' | 'UK' | 'EU' | 'NZ' | 'CA' | 'JP' | 'SG';

export interface RegionProfile {
  region: SupportedRegion;
  locale: string;
  currency: string;
  defaultTimeZone: string;
}

export const REGION_PROFILES: Record<SupportedRegion, RegionProfile> = {
  AU: { region: 'AU', locale: 'en-AU', currency: 'AUD', defaultTimeZone: 'Australia/Sydney' },
  US: { region: 'US', locale: 'en-US', currency: 'USD', defaultTimeZone: 'America/New_York' },
  UK: { region: 'UK', locale: 'en-GB', currency: 'GBP', defaultTimeZone: 'Europe/London' },
  EU: { region: 'EU', locale: 'de-DE', currency: 'EUR', defaultTimeZone: 'Europe/Berlin' },
  NZ: { region: 'NZ', locale: 'en-NZ', currency: 'NZD', defaultTimeZone: 'Pacific/Auckland' },
  CA: { region: 'CA', locale: 'en-CA', currency: 'CAD', defaultTimeZone: 'America/Toronto' },
  JP: { region: 'JP', locale: 'ja-JP', currency: 'JPY', defaultTimeZone: 'Asia/Tokyo' },
  SG: { region: 'SG', locale: 'en-SG', currency: 'SGD', defaultTimeZone: 'Asia/Singapore' },
};

export interface FormatRegionalInput {
  kind: 'currency' | 'number' | 'percent' | 'date';
  value: number | string;
  region: SupportedRegion;
  timeZone?: string;
}

export interface FormatRegionalResult {
  region: SupportedRegion;
  locale: string;
  formatted: string;
}

export function formatRegionalValue(input: FormatRegionalInput): FormatRegionalResult {
  const profile = REGION_PROFILES[input.region];
  if (!profile) {
    throw new Error(`Unsupported region: ${String(input.region)}`);
  }

  if (input.kind === 'date') {
    const date = typeof input.value === 'number' ? new Date(input.value) : new Date(String(input.value));
    if (Number.isNaN(date.getTime())) {
      throw new Error(`Invalid date value: ${String(input.value)}`);
    }
    const formatted = new Intl.DateTimeFormat(profile.locale, {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      timeZone: input.timeZone ?? profile.defaultTimeZone,
    }).format(date);
    return { region: profile.region, locale: profile.locale, formatted };
  }

  const numeric = typeof input.value === 'number' ? input.value : Number(input.value);
  if (!Number.isFinite(numeric)) {
    throw new Error(`Invalid numeric value: ${String(input.value)}`);
  }

  if (input.kind === 'currency') {
    const formatted = new Intl.NumberFormat(profile.locale, {
      style: 'currency',
      currency: profile.currency,
    }).format(numeric);
    return { region: profile.region, locale: profile.locale, formatted };
  }

  if (input.kind === 'percent') {
    const formatted = new Intl.NumberFormat(profile.locale, {
      style: 'percent',
      maximumFractionDigits: 2,
    }).format(numeric);
    return { region: profile.region, locale: profile.locale, formatted };
  }

  const formatted = new Intl.NumberFormat(profile.locale).format(numeric);
  return { region: profile.region, locale: profile.locale, formatted };
}

const MESSAGES: Record<SupportedRegion, Record<string, string>> = {
  AU: {
    'status.ready': 'Ready on this device',
    'approval.required': 'Approval required before running {{action}}',
    'privacy.localOnly': 'Private local mode active — zero cloud traffic',
    'update.available': 'An update is ready from GitHub ({{count}} changes)',
  },
  US: {
    'status.ready': 'Ready on this device',
    'approval.required': 'Approval required before running {{action}}',
    'privacy.localOnly': 'Private local mode active — zero cloud traffic',
    'update.available': 'An update is ready from GitHub ({{count}} changes)',
  },
  UK: {
    'status.ready': 'Ready on this device',
    'approval.required': 'Approval required before running {{action}}',
    'privacy.localOnly': 'Private local mode active — zero cloud traffic',
  },
  EU: {
    'status.ready': 'Auf diesem Gerät bereit',
    'approval.required': 'Genehmigung erforderlich vor {{action}}',
    'privacy.localOnly': 'Lokaler Datenschutzmodus aktiv — kein Cloud-Verkehr',
  },
  NZ: {
    'status.ready': 'Ready on this device',
    'approval.required': 'Approval required before running {{action}}',
  },
  CA: {
    'status.ready': 'Ready on this device',
    'approval.required': 'Approval required before running {{action}}',
  },
  JP: {
    'status.ready': 'このデバイスで準備完了',
    'approval.required': '{{action}} の実行には承認が必要です',
    'privacy.localOnly': 'ローカル専用モード有効 — クラウド通信なし',
  },
  SG: {
    'status.ready': 'Ready on this device',
    'approval.required': 'Approval required before running {{action}}',
  },
};

export interface TranslationResult {
  key: string;
  region: SupportedRegion;
  resolvedRegion: SupportedRegion | 'missing';
  fallbackUsed: boolean;
  text: string;
}

function interpolate(template: string, params?: Record<string, string | number>): string {
  if (!params) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (_m, k: string) =>
    Object.prototype.hasOwnProperty.call(params, k) ? String(params[k]) : `{{${k}}}`,
  );
}

export function translateWithFallback(
  key: string,
  region: SupportedRegion,
  params?: Record<string, string | number>,
): TranslationResult {
  const direct = MESSAGES[region]?.[key];
  if (direct !== undefined) {
    return {
      key,
      region,
      resolvedRegion: region,
      fallbackUsed: false,
      text: interpolate(direct, params),
    };
  }
  const fallbackAu = MESSAGES.AU[key];
  if (fallbackAu !== undefined) {
    return {
      key,
      region,
      resolvedRegion: 'AU',
      fallbackUsed: true,
      text: interpolate(fallbackAu, params),
    };
  }
  const fallbackUs = MESSAGES.US[key];
  if (fallbackUs !== undefined) {
    return {
      key,
      region,
      resolvedRegion: 'US',
      fallbackUsed: true,
      text: interpolate(fallbackUs, params),
    };
  }
  return {
    key,
    region,
    resolvedRegion: 'missing',
    fallbackUsed: true,
    text: `[missing:${key}]`,
  };
}
