/** A deliberately simple strength rule: length is what makes offline guessing expensive. */
export const MIN_PASSPHRASE_LENGTH = 12;

const COMMON = ['password', '123456', 'qwerty', 'letmein', 'iloveyou', 'ledgerline'];

/** Returns a problem to show the user, or null when the passphrase is acceptable. */
export function passphraseProblem(p: string): string | null {
  if (p.length < MIN_PASSPHRASE_LENGTH) return `Use at least ${MIN_PASSPHRASE_LENGTH} characters. Four or more unrelated words work well.`;
  if (new Set(p).size < 5) return 'Too repetitive. Use more varied characters or words.';
  // Strip every common password fragment; too little left over means the passphrase is mostly those.
  let rest = p.toLowerCase().replace(/[^a-z0-9]/g, '');
  for (const c of COMMON) rest = rest.split(c).join('');
  if (rest.length < 6) return 'Too close to a common password.';
  return null;
}
