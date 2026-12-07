// Acorta un texto al límite indicado y agrega "..." si se cortó.
export function truncar(texto, limite = 120) {
  if (!texto) return "";
  const limpio = String(texto).trim();
  if (limpio.length <= limite) return limpio;
  return `${limpio.slice(0, limite).trimEnd()}...`;
}
