/** Return token boundaries for the sentence containing the chosen word. */
export function sentenceRange(words: readonly string[], index = 0): { a: number; b: number } | null {
  if (!words.length) return null;
  const end = (word: string) => /[.!?。！？][”’"')\]]*$/.test(word);
  let a = Math.max(0, Math.min(words.length - 1, index)), b = a;
  while (a > 0 && !end(words[a - 1])) a--;
  while (b < words.length - 1 && !end(words[b])) b++;
  return { a, b };
}
