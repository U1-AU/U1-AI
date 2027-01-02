/** Which company's own logo goes beside a model, connector, plugin or skill. The files are in src/assets/brands. */

/** Vite fills this in when it builds the app. Outside Vite, as in the tests, there are no logo files to load. */
function brandFiles(): Record<string, () => Promise<string>> {
  try {
    return import.meta.glob('../assets/brands/*.svg', { query: '?raw', import: 'default' }) as Record<string, () => Promise<string>>;
  } catch {
    return {};
  }
}
const loaders = brandFiles();

export const BRAND_SLUGS = new Set(Object.keys(loaders).map((file) => file.replace(/^.*\/(.+)\.svg$/, '$1')));

/** Ordered: the first rule whose pattern fits wins. Model families come before the companies that sell them. */
const RULES: Array<[RegExp, string]> = [
  // Model families and the people who make them
  [/\bgpt-oss\b|\bgpt[-\d]|\bchatgpt\b|\bo[134](-mini|-pro)?\b|\bdall-?e\b|\bwhisper\b|\bcodex\b|^openai\b|\bopenai\b/i, 'openai'],
  [/\bclaude\b|\bsonnet\b|\bopus\b|\bhaiku\b/i, 'claude'],
  [/\banthropic\b/i, 'anthropic'],
  [/\bgemma\d*\b|\bgemma/i, 'gemma'],
  [/\bgemini\b/i, 'gemini'],
  [/\bqwen|\bqwq\b/i, 'qwen'],
  [/\bdeepseek/i, 'deepseek'],
  [/\bllama\.?cpp\b/i, 'llamacpp'],
  [/\bllama|\bmeta\b|\bcodellama/i, 'meta'],
  [/\bmistral|\bmixtral|\bcodestral|\bdevstral|\bmagistral|\bministral|\bpixtral|\bvoxtral/i, 'mistral'],
  [/\bphi-?\d|\bphi\b|\bmicrosoft\b|\bbing\b|\bmicrosoft learn\b/i, 'microsoft'],
  [/\bgranite|\bibm\b/i, 'ibm'],
  [/\bnemotron|\bnvidia\b/i, 'nvidia'],
  [/\bglm\d*|\bzhipu|\bchatglm|\bcodegeex/i, 'zhipu'],
  [/\bkimi\b|\bmoonshot/i, 'kimi'],
  [/\bminimax/i, 'minimax'],
  [/\bgrok\b/i, 'grok'],
  [/\bxai\b|\bx\.ai\b/i, 'xai'],
  [/\bcommand-?r|\baya\b|\bcohere/i, 'cohere'],
  [/\bstable-?diffusion|\bsdxl\b|\bstability\b/i, 'stability'],
  [/\bflux\b/i, 'flux'],
  [/\bblack forest\b|\bbfl\b/i, 'bfl'],
  [/\bcomfy/i, 'comfyui'],
  [/\bmidjourney/i, 'midjourney'],
  [/\bperplexity|\bsonar\b|\bpplx/i, 'perplexity'],
  [/\bnomic/i, 'nomic'],
  [/\bjina\b/i, 'jina'],
  [/\bvoyage\b/i, 'voyage'],
  [/\byi-|\b01-?ai\b/i, 'yi'],
  [/\binternlm|\binternvl/i, 'internlm'],
  [/\bhunyuan/i, 'hunyuan'],
  [/\bbaichuan/i, 'baichuan'],
  [/\bstep-?\d|\bstepfun/i, 'stepfun'],
  [/\bfalcon|\btii\b/i, 'tii'],
  [/\bolmo|\btulu|\ballen ?ai\b/i, 'allenai'],
  [/\blfm\d*|\bliquid\b/i, 'liquid'],
  [/\bsolar\b|\bupstage/i, 'upstage'],
  [/\bjamba\b|\bai21/i, 'ai21'],
  // Where models run
  [/\bollama\b/i, 'ollama'],
  [/\bopenrouter\b/i, 'openrouter'],
  [/\bomniroute\b/i, 'omniroute'],
  [/\bhugging ?face\b|\bhf\.co\b/i, 'huggingface'],
  [/\blm ?studio\b/i, 'lmstudio'],
  [/\bmlx\b/i, 'mlx'],
  [/\bgroq\b/i, 'groq'],
  [/\btogether\b/i, 'together'],
  [/\bfireworks\b/i, 'fireworks'],
  [/\breplicate\b/i, 'replicate'],
  [/\bcerebras\b/i, 'cerebras'],
  [/\bvertex/i, 'vertexai'],
  [/\bbedrock\b/i, 'bedrock'],
  // Connectors, plugins and skills
  [/\bplaywright\b|^browser$/i, 'playwright'],
  [/\bchrome\b|\bpage checker\b|\bdevtools\b/i, 'chrome'],
  [/\bcontext7\b|\bupstash\b|^library docs$/i, 'upstash'],
  [/@modelcontextprotocol\/|\bmcp-server-time\b|^documents$|^knowledge graph$|^step-by-step thinking$|^time zones$|\bmodel context protocol\b|^mcp\b/i, 'mcp'],
  [/\bgithub copilot\b/i, 'githubcopilot'],
  [/\bgithub\b|\bdeepwiki\b/i, 'github'],
  [/\bgitlab\b/i, 'gitlab'],
  [/\bbitbucket\b/i, 'bitbucket'],
  [/\bnotion\b/i, 'notion'],
  [/\btodoist\b/i, 'todoist'],
  [/\bevernote\b/i, 'evernote'],
  [/\bzapier\b/i, 'zapier'],
  [/\bfireflies\b/i, 'fireflies'],
  [/\bcanva\b/i, 'canva'],
  [/\brunway/i, 'runway'],
  [/\bduckduckgo\b/i, 'duckduckgo'],
  [/\barxiv\b/i, 'arxiv'],
  [/\bbrave\b/i, 'brave'],
  [/\bexa\b/i, 'exa'],
  [/\btavily\b/i, 'tavily'],
  [/\bfirecrawl\b/i, 'firecrawl'],
  [/\belevenlabs\b/i, 'elevenlabs'],
  [/\blinear\b/i, 'linear'],
  [/\bsentry\b/i, 'sentry'],
  [/\bxcode\b/i, 'xcode'],
  [/\baws\b|\bamazon web services\b/i, 'aws'],
  [/\bazure\b/i, 'azure'],
  [/\bcloudflare\b/i, 'cloudflare'],
  [/\bsvelte\b/i, 'svelte'],
  [/\bvercel\b/i, 'vercel'],
  [/\bsupabase\b/i, 'supabase'],
  [/\bneon\b/i, 'neon'],
  [/\bprisma\b/i, 'prisma'],
  [/\bmongo/i, 'mongodb'],
  [/\brailway\b/i, 'railway'],
  [/\bdigitalocean\b/i, 'digitalocean'],
  [/\bkubernetes\b|\bk8s\b/i, 'kubernetes'],
  [/\bstripe\b/i, 'stripe'],
  [/\bshopify\b/i, 'shopify'],
  [/\bposthog\b/i, 'posthog'],
  [/\bresend\b/i, 'resend'],
  [/\bairtable\b/i, 'airtable'],
  [/\bmonday\b/i, 'monday'],
  [/\bwebflow\b/i, 'webflow'],
  [/\bwix\b/i, 'wix'],
  [/\bblender\b/i, 'blender'],
  [/\bfigma\b/i, 'figma'],
  [/\bslack\b/i, 'slack'],
  [/\bdiscord\b/i, 'discord'],
  [/\bspotify\b/i, 'spotify'],
  [/\bgmail\b/i, 'gmail'],
  [/\bgoogle drive\b|\bgdrive\b/i, 'googledrive'],
  [/\bgoogle calendar\b/i, 'googlecalendar'],
  [/\bgoogle docs\b/i, 'googledocs'],
  [/\bgoogle sheets\b/i, 'googlesheets'],
  [/\btelegram\b/i, 'telegram'],
  [/\bwhatsapp\b/i, 'whatsapp'],
  [/\bdropbox\b/i, 'dropbox'],
  [/\bjira\b/i, 'jira'],
  [/\bconfluence\b/i, 'confluence'],
  [/\basana\b/i, 'asana'],
  [/\btrello\b/i, 'trello'],
  [/\bclickup\b/i, 'clickup'],
  [/\bobsidian\b/i, 'obsidian'],
  [/\bdocker\b/i, 'docker'],
  [/\byoutube\b/i, 'youtube'],
  [/\breddit\b/i, 'reddit'],
  [/\bfirebase\b/i, 'firebase'],
  [/\bpostgres/i, 'postgresql'],
  [/\bredis\b/i, 'redis'],
  [/\bsqlite\b/i, 'sqlite'],
  [/\bhome assistant\b/i, 'homeassistant'],
  [/\bpython\b/i, 'python'],
  [/\bnode\.?js\b/i, 'nodedotjs'],
  [/\bnetlify\b/i, 'netlify'],
  [/\bpostman\b/i, 'postman'],
  [/\bhubspot\b/i, 'hubspot'],
  [/\bzoom\b/i, 'zoom'],
  [/\bwordpress\b/i, 'wordpress'],
  [/\bjupyter\b/i, 'jupyter'],
  [/\bkaggle\b/i, 'kaggle'],
  [/\bwikipedia\b/i, 'wikipedia'],
  [/\bwolfram\b/i, 'wolfram'],
  [/\btradingview\b/i, 'tradingview'],
  [/\bcoinbase\b/i, 'coinbase'],
  [/\bbinance\b/i, 'binance'],
  [/\bpaypal\b/i, 'paypal'],
  [/\bquickbooks\b/i, 'quickbooks'],
  [/\bxero\b/i, 'xero'],
  [/\bapple\b|\bmacos\b|\bicloud\b/i, 'apple'],
  [/\bn8n\b/i, 'n8n'],
  [/\blangchain\b/i, 'langchain'],
  [/\bllamaindex\b/i, 'llamaindex'],
  [/\bdify\b/i, 'dify'],
  [/\bcursor\b/i, 'cursor'],
  [/\bwindsurf\b/i, 'windsurf'],
  [/\bcline\b/i, 'cline'],
  [/\breplit\b/i, 'replit'],
  [/\blovable\b/i, 'lovable'],
  [/\bsuno\b/i, 'suno'],
  [/\bideogram\b/i, 'ideogram'],
  [/\bluma\b/i, 'luma'],
  [/\bkling\b/i, 'kling'],
  [/\bfal\.ai\b/i, 'fal'],
  [/\bgoogle\b/i, 'google'],
];

/** The cloud companies U1 knows by id. */
const PROVIDERS: Record<string, string> = { anthropic: 'claude', openai: 'openai', google: 'gemini', openrouter: 'openrouter', ollama: 'ollama', omniroute: 'omniroute' };

/** The logo for this name, model id, address or command, if a company's logo fits it. */
export function brandOf(...hints: Array<string | undefined | null>): string | undefined {
  for (const raw of hints) {
    if (!raw) continue;
    const text = String(raw);
    const provider = text.match(/^(anthropic|openai|google|openrouter|ollama|omniroute):/i)?.[1]?.toLowerCase();
    // A cloud model keeps its maker's mark; the provider is only the fallback.
    const bare = provider ? text.slice(provider.length + 1) : text;
    // A name that fits a company whose logo U1 lacks gets none, never a wrong one.
    const rule = RULES.find(([pattern]) => pattern.test(bare));
    if (rule) {
      if (BRAND_SLUGS.has(rule[1])) return rule[1];
      if (provider && BRAND_SLUGS.has(PROVIDERS[provider])) return PROVIDERS[provider];
      // A company whose logo U1 lacks: try the next hint, such as the model's family, never a guess.
      continue;
    }
    if (provider && BRAND_SLUGS.has(PROVIDERS[provider])) return PROVIDERS[provider];
    const exact = PROVIDERS[text.toLowerCase()];
    if (exact && BRAND_SLUGS.has(exact)) return exact;
  }
  return undefined;
}

const cache = new Map<string, Promise<string>>();
let made = 0;
/** The logo's SVG, with its ids made unique so two copies on one page don't share gradients. */
export function loadBrand(slug: string): Promise<string> {
  const loader = loaders[`../assets/brands/${slug}.svg`];
  if (!loader) return Promise.resolve('');
  let svg = cache.get(slug);
  if (!svg) {
    svg = loader().catch((error: unknown) => {
      // Do not permanently cache a failed lazy import.
      cache.delete(slug);
      throw error;
    });
    cache.set(slug, svg);
  }
  return svg.then((text) => {
    if (!/\bid="/.test(text)) return text;
    const tag = `b${++made}`;
    return text.replace(/\bid="([^"]+)"/g, `id="$1-${tag}"`).replace(/url\(#([^)]+)\)/g, `url(#$1-${tag})`).replace(/href="#([^"]+)"/g, `href="#$1-${tag}"`);
  });
}
