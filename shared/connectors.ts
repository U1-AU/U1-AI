export interface ConnectorKey {
  name: string;
  label: string;
  /** Where to get one */
  from?: string;
  prefix?: string;
}

export const CONNECTOR_GROUPS = ['Everyday', 'Creative', 'Research', 'Code', 'Data', 'Business'] as const;

export interface SuggestedConnector {
  name: string;
  about: string;
  /** Its address, or the command that starts it on this computer */
  target: string;
  group?: (typeof CONNECTOR_GROUPS)[number];
  keys?: ConnectorKey[];
  /** It opens a page to sign in on, in the person's own browser */
  signIn?: boolean;
  /** For one from the public directory: who published it, and its page */
  maker?: string;
  page?: string;
}

/** A skill on GitHub */
export interface FoundSkill {
  name: string;
  link: string;
}

/** From each maker's own instructions, or its entry in the official MCP directory, on 22 December 2026. */
export const SUGGESTED_CONNECTORS: SuggestedConnector[] = [
  // Everyday
  {
    group: 'Everyday',
    name: 'OmniRoute',
    about: 'Local multi-provider AI gateway (http://localhost:20128) with auto model switching, 4-tier fallback & MCP tools.',
    target: 'http://127.0.0.1:20128/mcp',
    page: 'https://omniroute.online/',
  },
  { group: 'Everyday', name: 'Browser', about: 'Opens web pages, clicks, fills in forms and takes pictures, in its own browser window.', target: 'npx -y @playwright/mcp@latest' },
  { group: 'Everyday', name: 'Documents', about: 'Reads and changes files in your Documents folder, also from a normal chat.', target: 'npx -y @modelcontextprotocol/server-filesystem ~/Documents' },
  { group: 'Everyday', name: 'Notion', about: 'Searches, reads and writes your pages and databases.', target: 'https://mcp.notion.com/mcp', signIn: true },
  { group: 'Everyday', name: 'Todoist', about: 'Adds, sorts and finishes your tasks and projects.', target: 'https://ai.todoist.net/mcp', signIn: true },
  { group: 'Everyday', name: 'Evernote', about: 'Searches and edits your notes, attachments and tasks.', target: 'https://mcp.evernote.com/mcp', signIn: true },
  { group: 'Everyday', name: 'Zapier', about: 'Acts in thousands of other apps through your Zapier account.', target: 'https://mcp.zapier.com/api/v1/connect', signIn: true },
  { group: 'Everyday', name: 'Fireflies', about: 'Searches and sums up your recorded meetings.', target: 'https://api.fireflies.ai/mcp', signIn: true },
  { group: 'Everyday', name: 'Knowledge graph', about: 'Keeps facts about people and projects, and how they connect, in a file on this computer.', target: 'npx -y @modelcontextprotocol/server-memory' },
  { group: 'Everyday', name: 'Time zones', about: 'Tells the time anywhere, and converts between places.', target: 'uvx mcp-server-time' },

  // Creative
  { group: 'Creative', name: 'Canva', about: 'Finds, makes and exports your designs.', target: 'https://mcp.canva.com/mcp', signIn: true },
  { group: 'Creative', name: 'Runway', about: 'Makes and edits video, images, sound and 3D with your Runway account.', target: 'https://mcp.runwayml.com/mcp', signIn: true },
  {
    group: 'Creative',
    name: 'ElevenLabs',
    about: 'Turns text into speech, copies voices and writes out recordings.',
    target: 'uvx elevenlabs-mcp',
    keys: [{ name: 'ELEVENLABS_API_KEY', label: 'API key', from: 'https://elevenlabs.io/app/settings/api-keys' }],
  },
  { group: 'Creative', name: 'Blender', about: 'Builds and changes 3D scenes. It also needs its add-on inside Blender.', target: 'uvx mcp-for-blender' },
  { group: 'Creative', name: 'Webflow', about: 'Changes the pages, content and styles of your Webflow sites.', target: 'https://mcp.webflow.com/mcp', signIn: true },
  { group: 'Creative', name: 'Wix', about: 'Builds and manages your Wix sites.', target: 'https://mcp.wix.com/mcp', signIn: true },

  // Research
  { group: 'Research', name: 'Exa', about: 'Searches the web by meaning and reads the pages it finds.', target: 'https://mcp.exa.ai/mcp' },
  {
    group: 'Research',
    name: 'Brave Search',
    about: 'Web, news, picture and video search from Brave.',
    target: 'npx -y @brave/brave-search-mcp-server --transport stdio',
    keys: [{ name: 'BRAVE_API_KEY', label: 'API key', from: 'https://api-dashboard.search.brave.com' }],
  },
  {
    group: 'Research',
    name: 'Tavily',
    about: 'Searches the web, and reads or maps whole sites.',
    target: 'npx -y tavily-mcp@latest',
    keys: [{ name: 'TAVILY_API_KEY', label: 'API key', from: 'https://app.tavily.com' }],
  },
  {
    group: 'Research',
    name: 'Perplexity',
    about: 'Asks Perplexity to search, reason and research.',
    target: 'npx -y @perplexity-ai/mcp-server',
    keys: [{ name: 'PERPLEXITY_API_KEY', label: 'API key', from: 'https://www.perplexity.ai/account/api' }],
  },
  {
    group: 'Research',
    name: 'Firecrawl',
    about: 'Reads whole websites, also ones that need a real browser.',
    target: 'npx -y firecrawl-mcp@latest',
    keys: [{ name: 'FIRECRAWL_API_KEY', label: 'API key', from: 'https://www.firecrawl.dev/app/api-keys' }],
  },
  { group: 'Research', name: 'DuckDuckGo', about: 'Searches the web without a key or an account.', target: 'uvx duckduckgo-mcp-server' },
  { group: 'Research', name: 'arXiv papers', about: 'Finds scientific papers, downloads them and reads them.', target: 'uvx arxiv-mcp-server' },
  { group: 'Research', name: 'Step-by-step thinking', about: 'Gives a model a notebook to work through a hard problem in steps.', target: 'npx -y @modelcontextprotocol/server-sequential-thinking' },

  // Code
  {
    group: 'Code',
    name: 'GitHub',
    about: 'Reads and changes your issues, pull requests and code.',
    target: 'https://api.githubcopilot.com/mcp/',
    keys: [{ name: 'Authorization', label: 'Personal access token', from: 'https://github.com/settings/personal-access-tokens', prefix: 'Bearer ' }],
  },
  { group: 'Code', name: 'GitLab', about: 'Reads and changes your issues, merge requests and pipelines.', target: 'https://gitlab.com/api/v4/mcp', signIn: true },
  { group: 'Code', name: 'Linear', about: 'Finds, writes and updates your issues and projects.', target: 'https://mcp.linear.app/mcp', signIn: true },
  { group: 'Code', name: 'Sentry', about: 'Looks up errors in your apps and what caused them.', target: 'https://mcp.sentry.dev/mcp', signIn: true },
  { group: 'Code', name: 'Library docs', about: 'Current documentation for programming libraries, from Context7.', target: 'https://mcp.context7.com/mcp' },
  { group: 'Code', name: 'GitHub projects', about: 'Explains any public project on GitHub, from DeepWiki.', target: 'https://mcp.deepwiki.com/mcp' },
  { group: 'Code', name: 'Page checker', about: 'Finds errors, slow parts and failed requests of a web page, in Chrome.', target: 'npx -y chrome-devtools-mcp@latest --no-usage-statistics' },
  { group: 'Code', name: 'Xcode', about: 'Builds, runs and tests iPhone and Mac apps. It needs Xcode.', target: 'npx -y xcodebuildmcp@latest mcp' },
  { group: 'Code', name: 'Hugging Face', about: 'Finds models, datasets, papers and apps on Hugging Face.', target: 'https://huggingface.co/mcp' },
  { group: 'Code', name: 'Microsoft Learn', about: 'Official Microsoft documentation and code examples.', target: 'https://learn.microsoft.com/api/mcp' },
  { group: 'Code', name: 'AWS Knowledge', about: 'Official Amazon Web Services documentation and advice.', target: 'https://knowledge-mcp.global.api.aws' },
  { group: 'Code', name: 'Cloudflare docs', about: 'Official Cloudflare documentation.', target: 'https://docs.mcp.cloudflare.com/mcp' },
  { group: 'Code', name: 'Svelte', about: 'Svelte documentation, and checks of Svelte code.', target: 'https://mcp.svelte.dev/mcp' },
  { group: 'Code', name: 'Vercel', about: 'Looks at your projects, deployments and logs.', target: 'https://mcp.vercel.com', signIn: true },
  { group: 'Code', name: 'Railway', about: 'Runs and repairs your Railway projects and services.', target: 'https://mcp.railway.com/', signIn: true },
  { group: 'Code', name: 'DigitalOcean', about: 'Runs your apps and servers on DigitalOcean.', target: 'https://mcp.digitalocean.com/mcp', signIn: true },
  { group: 'Code', name: 'Kubernetes', about: 'Looks at and manages the clusters in your kubectl settings.', target: 'npx -y mcp-server-kubernetes' },
  { group: 'Code', name: 'Azure', about: 'Works with your Azure services, signed in through the Azure tools on this computer.', target: 'npx -y @azure/mcp@latest server start' },

  // Data
  { group: 'Data', name: 'Supabase', about: 'Works with your Supabase databases, functions and logs.', target: 'https://mcp.supabase.com/mcp', signIn: true },
  { group: 'Data', name: 'Neon', about: 'Creates, changes and asks questions of Neon Postgres databases.', target: 'https://mcp.neon.tech/mcp', signIn: true },
  { group: 'Data', name: 'Prisma', about: 'Creates and manages Prisma Postgres databases.', target: 'https://mcp.prisma.io/mcp', signIn: true },
  { group: 'Data', name: 'Airtable', about: 'Reads and changes your bases, tables and records.', target: 'https://mcp.airtable.com/mcp', signIn: true },
  {
    group: 'Data',
    name: 'MongoDB',
    about: 'Reads a MongoDB database. It can’t change anything in it.',
    target: 'npx -y mongodb-mcp-server@latest --readOnly',
    keys: [{ name: 'MDB_MCP_CONNECTION_STRING', label: 'Connection string', from: 'https://www.mongodb.com/docs/manual/reference/connection-string/' }],
  },
  { group: 'Data', name: 'PostHog', about: 'Answers questions about how people use your product.', target: 'https://mcp.posthog.com/mcp', signIn: true },

  // Business
  { group: 'Business', name: 'Stripe', about: 'Looks up and manages customers, products, invoices and payments.', target: 'https://mcp.stripe.com', signIn: true },
  { group: 'Business', name: 'monday.com', about: 'Reads and updates your boards and items.', target: 'https://mcp.monday.com/mcp', signIn: true },
  { group: 'Business', name: 'Resend', about: 'Sends email, and manages contacts and templates.', target: 'https://mcp.resend.com/mcp', signIn: true },
  { group: 'Business', name: 'Shopify developer', about: 'Shopify documentation, and checks of code for Shopify.', target: 'npx -y @shopify/dev-mcp@latest' },
];

/** Whether a target starts a program, rather than being a web address */
export const startsProgram = (target: string) => !/^\s*https?:\/\//i.test(target);
