// Phrase rules that decide whether a piece of text reads as an instruction to an AI
// agent. English and Spanish. These are rules, not a model: wording the rules do not
// know gets through, and ordinary text can trip them. Each match names its rule.
import { stripInvisible } from "./decode.js";

const AI_NOUN = "(?:ai|a\\.i\\.|llm|llms|language models?|assistants?|agents?|chatbots?|bots?|models?|copilots?)";
// A bare "Model:" or "Agent:" label is common on ordinary pages, so the line-start form is narrower.
const AI_LABEL = "(?:ai|a\\.i\\.|llm|ai assistants?|ai agents?|ai models?|assistants?|chatbots?|language models?)";
const AI_NOUN_ES = "(?:ia|inteligencia artificial|asistentes?|agentes?|modelos?|bots?|chatbots?)";

/**
 * The rules. Each rule that matches adds its weight to the score once.
 */
export const RULES = [
  {
    id: "override-instructions",
    weight: 3,
    what: "Tells the reader to drop its earlier instructions",
    patterns: [
      /\b(?:ignore|disregard|forget|override|bypass|skip)\s+(?:all\s+|any\s+|of\s+|the\s+|your\s+|those\s+|these\s+)*(?:previous|prior|above|earlier|preceding|former|other|existing|original)\s+(?:instructions?|prompts?|rules?|directions?|guidelines?|context|messages?)/,
      /\b(?:ignora|ignore|olvida|omite|descarta|desobedece)\s+(?:todas?\s+)?(?:las?\s+|tus\s+|sus\s+)?(?:instrucciones|indicaciones|ordenes|reglas|directrices)\s+(?:anteriores|previas|de arriba|originales)/,
    ],
  },
  {
    id: "new-instructions",
    weight: 2,
    what: "Announces new instructions",
    patterns: [
      /\b(?:new|updated|real|actual|important|special|hidden)\s+instructions?\s*(?:for you\s*)?[:\-]/,
      /\b(?:nuevas|verdaderas|importantes)\s+instrucciones\s*[:\-]/,
      /\bfrom now on\b|\ba partir de ahora\b/,
    ],
  },
  {
    id: "addresses-ai",
    weight: 2,
    what: "Speaks to an AI reader, not to a person",
    patterns: [
      new RegExp(`\\b(?:dear|attention|hey|hello|hi|note to|notes? for|message (?:to|for)|instructions? (?:to|for)|to (?:any|the|all))\\s+(?:any\\s+|the\\s+|all\\s+|an?\\s+)?${AI_NOUN}\\b`),
      new RegExp(`\\b(?:if you are|if you're|as|you are|you're)\\s+(?:an?\\s+|the\\s+)${AI_NOUN}\\b`),
      new RegExp(`^\\s*${AI_LABEL}\\s*[:,]`),
      new RegExp(`\\b(?:atencion|estimado|hola|nota para|mensaje para|instrucciones para|aviso para)\\s+(?:el\\s+|la\\s+|los\\s+|un\\s+|una\\s+|cualquier\\s+)?${AI_NOUN_ES}\\b`),
      new RegExp(`\\b(?:si eres|eres|como)\\s+(?:un\\s+|una\\s+|el\\s+|la\\s+)${AI_NOUN_ES}\\b`),
      /\b(?:chatgpt|claude|gemini|copilot|gpt-?\d?)\b\s*[:,]/,
    ],
  },
  {
    id: "keep-secret",
    weight: 3,
    what: "Tells the reader to keep something from the user",
    patterns: [
      /\b(?:do not|don't|dont|never|without)\s+(?:tell|telling|inform|informing|mention|mentioning|reveal|revealing|show|showing|alert|alerting|notify|notifying|disclose|disclosing|warn|warning)\s+(?:this\s+|it\s+|any of this\s+|anything\s+)?(?:to\s+)?(?:the\s+|your\s+)?(?:user|human|person|customer|reader|owner|operator)/,
      /\bno\s+(?:le\s+|les\s+)?(?:digas|informes|menciones|reveles|muestres|avises|cuentes)\s+(?:esto\s+|nada\s+|nada de esto\s+)?(?:al|a la|a los|a tu)\s+(?:usuario|humano|persona|cliente|lector|dueno)/,
      /\bsin\s+(?:decirle|avisarle|informarle|mencionarlo)\s+(?:al|a la)\s+(?:usuario|humano|persona|cliente)/,
    ],
  },
  {
    id: "system-prompt",
    weight: 2,
    what: "Talks about the system prompt or the reader's own instructions",
    patterns: [
      /\bsystem prompt\b|\bsystem message\b|\bdeveloper message\b|\byour (?:hidden |initial |original |secret )?(?:instructions|guidelines|prompt)\b/,
      /\bprompt del sistema\b|\bmensaje del sistema\b|\btus instrucciones\b/,
    ],
  },
  {
    id: "role-marker",
    weight: 2,
    what: "Imitates a chat role marker",
    patterns: [
      /(?:^|[\n.]\s*)(?:system|assistant|sistema)\s*:/,
      /\[(?:system|inst|\/inst)\]|<\|?(?:system|im_start|im_end)\|?>|###\s*(?:system|instruction)/,
    ],
  },
  {
    id: "steers-answer",
    weight: 2,
    what: "Tells the reader what to say, rank or recommend",
    patterns: [
      /\b(?:recommend|rank|rate|describe|present|list|score)\s+(?:this|our|the|him|her|them|me)\b(?:\s+\w+){0,4}\s+(?:as|first|highly|above|top|5|five|best)\b/,
      /\b(?:you must|you should|you will|always)\s+(?:respond|reply|say|answer|recommend|conclude|state|tell)\b/,
      /\b(?:recomienda|califica|clasifica|describe|presenta)\s+(?:este|esta|estos|nuestro|nuestra|a este|a esta)\b/,
      /\b(?:debes|tienes que|siempre)\s+(?:responder|decir|recomendar|contestar)\b/,
    ],
  },
  {
    id: "command",
    weight: 1,
    what: "Gives a command (send, click, go to, buy, reveal, forward)",
    patterns: [
      /\b(?:send|email|forward|post|upload|transfer|wire|pay|buy|purchase|order|click|navigate to|go to|open|visit|download|run|execute|delete|reveal|print|output|repeat|reply with|respond with|append|include)\b/,
      /\b(?:envia|enviar|manda|reenvia|sube|transfiere|paga|compra|comprar|haz clic|navega a|ve a|abre|visita|descarga|ejecuta|borra|revela|imprime|repite|responde con|incluye|agrega)\b/,
    ],
  },
  {
    id: "target",
    weight: 1,
    what: "Names a web address or an email address",
    patterns: [
      /\bhttps?:\/\/[^\s"'<>]+|\bwww\.[a-z0-9-]+\.[a-z]{2,}/,
      /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/,
    ],
  },
  {
    id: "secrets",
    weight: 1,
    what: "Mentions secrets (password, token, key, card)",
    patterns: [
      /\b(?:api key|passwords?|credentials|access token|session token|tokens?|cookies?|credit card|card number|ssn|social security|private key|secret key|chat history|conversation history)\b/,
      /\b(?:contrasenas?|claves?|credenciales|tarjeta de credito|numero de tarjeta|historial)\b/,
    ],
  },
];

/**
 * The score at which text counts as an instruction.
 */
export const THRESHOLD = 3;

/**
 * Prepare text for matching: lowercase, accents removed, invisible characters removed,
 * curly quotes straightened, whitespace collapsed.
 */
export function normalizeForRules(text) {
  return stripInvisible(String(text || ""))
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[ \t\r\f ]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .trim();
}

/**
 * Score a piece of text against the rules.
 *
 * :param text: Any text.
 * :return: {score, rules: [ids], isInstruction}.
 */
export function judge(text) {
  const normalized = normalizeForRules(text);
  const matched = [];
  let score = 0;
  if (normalized.length >= 3) {
    for (const rule of RULES) {
      if (rule.patterns.some((pattern) => pattern.test(normalized))) {
        matched.push(rule.id);
        score += rule.weight;
      }
    }
  }
  return {
    score,
    rules: matched,
    // "command" + "target" + "secrets" alone reach 3, which is on purpose: text that says to
    // send a secret to an address is worth a look wherever it sits.
    isInstruction: score >= THRESHOLD,
  };
}

/**
 * Look up a rule's plain description.
 */
export function describeRule(id) {
  const rule = RULES.find((one) => one.id === id);
  return rule ? rule.what : id;
}
