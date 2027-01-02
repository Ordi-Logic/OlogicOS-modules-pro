// Le texte d'erreur d'un job vient de l'équipement : secrets masqués avant de le remettre à l'IA.
const SECRET_TEXT = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, '********'],
  [/(bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, '$1********'],
  [/(:\/\/[^\s/:@]+:)[^\s/@]+(@)/g, '$1********$2'],
  [/((?:pass(?:word|wd)?|pwd|secret|token|api[-_]?key|authorization|credential)s?["']?\s*[:=]\s*["']?)[^\s"',;&]+/gi, '$1********'],
];
export const redactText = (text, max = 500) => (typeof text === 'string' ? SECRET_TEXT.reduce((s, [re, by]) => s.replace(re, by), text).slice(0, max) : null);
