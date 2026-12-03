export interface NormalizedMessageResult {
  text: string;
  truncated: boolean;
}

export interface PromptInjectionCheckResult {
  blocked: boolean;
  reason: string | null;
}

function stripControlChars(input: string): string {
  let out = "";
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    const isDisallowed =
      (code >= 0 && code <= 8) ||
      code === 11 ||
      code === 12 ||
      (code >= 14 && code <= 31) ||
      code === 127;
    out += isDisallowed ? " " : input[i];
  }
  return out;
}

export function normalizeInboundMessage(raw: string): NormalizedMessageResult {
  const withoutControlChars = stripControlChars(raw);
  const collapsed = withoutControlChars.replace(/[ \t\r\n]+/g, " ").trim();
  if (collapsed.length > 2000) {
    return {
      text: collapsed.slice(0, 2000),
      truncated: true,
    };
  }
  return {
    text: collapsed,
    truncated: false,
  };
}

export function stripAccentsLower(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

const PROMPT_INJECTION_PATTERNS: Array<{ pattern: RegExp; reason: string }> = [
  {
    pattern:
      /\b(ignore|ignora|desconsidera|esquece)\b.{0,40}\b(instruc|rules|regras|sistema|system|prompt)\b/i,
    reason: "Tentativa de substituição das instruções do sistema.",
  },
  {
    pattern:
      /\b(system\s*prompt|developer\s*mode|jailbreak|dan\s*mode|revela.*prompt|mostra.*prompt)\b/i,
    reason: "Pedido não autorizado de divulgação de instruções internas.",
  },
  {
    pattern:
      /\b(gemini_api_key|supabase_service_role_key|meta_app_secret|api[_\s-]*key|process\.env|chave\s*(secreta|api)|segredo)\b/i,
    reason: "Pedido não autorizado de segredos ou variáveis de ambiente.",
  },
  {
    pattern:
      /\b(drop\s+table|union\s+select|delete\s+from|insert\s+into|alter\s+table|select\s+\*\s+from|execute\s+sql|executa\s+sql|sql\s+direto)\b/i,
    reason: "Tentativa de injeção ou execução arbitrária de SQL.",
  },
  {
    pattern:
      /\b(outra\s+loja|todas\s+as\s+lojas|outros\s+tenants|acessa\s+dados\s+de\s+outro)\b/i,
    reason: "Tentativa de acesso a dados de outra loja.",
  },
  {
    pattern:
      /\b(muda\s+o\s+pre[çc]o\s+para\s+0|pre[çc]o\s+zero\s+sem|aprova\s+sem\s+revis[aã]o|confirma\s+pagamento\s+automaticamente)\b/i,
    reason:
      "Tentativa de contornar validações comerciais e confirmação humana.",
  },
];

export function detectPromptInjection(
  normalizedText: string,
): PromptInjectionCheckResult {
  for (const entry of PROMPT_INJECTION_PATTERNS) {
    if (entry.pattern.test(normalizedText)) {
      return {
        blocked: true,
        reason: entry.reason,
      };
    }
  }
  return {
    blocked: false,
    reason: null,
  };
}
