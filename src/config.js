// All tunables in one place. Nothing else in the codebase reads process.env.
const env = process.env;
const num = (v, d) => (v === undefined || v === '' ? d : Number(v));

export const config = {
  port: num(env.PORT, 3000),
  databaseUrl: env.DATABASE_URL || env.POSTGRES_URL || '',
  appSecret: env.APP_SECRET || 'dev-only-secret',
  opsPassword: env.OPS_PASSWORD || 'dellivery-demo',
  showDemoLogin: env.SHOW_DEMO_LOGIN === '1',
  evalHooks: env.EVAL_HOOKS === '1',
  publicUrl: env.PUBLIC_URL || '',

  tmsBase: env.TMS_BASE_URL || 'https://d2fx6o52qv8n2b.cloudfront.net',
  tmsKey: env.TMS_API_KEY || '',
  tmsPerMinute: num(env.TMS_PER_MINUTE, 28), // documented limit is 30; keep headroom
  tmsPollPerMinute: num(env.TMS_POLL_PER_MINUTE, 14), // polling may never starve live chats
  tmsTimeoutMs: num(env.TMS_TIMEOUT_MS, 8000),
  tmsDeadlineMs: num(env.TMS_DEADLINE_MS, 90000),
  tmsBackoffMs: num(env.TMS_BACKOFF_MS, 300),
  pollPages: num(env.POLL_PAGES_PER_TICK, 12),

  // Older NDRs are started by ops in batches; only fresh ones are contacted automatically.
  autoContactHours: num(env.AUTO_CONTACT_HOURS, 2),
  reminderMinutes: num(env.REMINDER_MINUTES, 45),
  handoffMinutes: num(env.HANDOFF_MINUTES, 45),
  opsContact: env.OPS_CONTACT || 'help@dellivery.example',

  llmKey: env.LLM_API_KEY || '',
  llmModel: env.LLM_MODEL || '',
  llmUsdPerMTokIn: num(env.LLM_USD_PER_MTOK_IN, 4),
  llmUsdPerMTokOut: num(env.LLM_USD_PER_MTOK_OUT, 20),
  // Planning assumptions, not measured: replace with the finance team's numbers.
  usdInr: num(env.USD_INR, 90),
  waTemplateInr: num(env.WA_TEMPLATE_INR, 0.15),
};

// Injectable clock so date rules and reminders are testable.
export const clock = { now: () => new Date() };
