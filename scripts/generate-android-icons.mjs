// Compatibilidade: os ícones Android agora são gerados pelo gerador
// único a partir do logo (scripts/generate-icons.mjs --android).
process.argv.push('--android');
await import('./generate-icons.mjs');
