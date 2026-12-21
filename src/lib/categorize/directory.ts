/**
 * The merchant list bundled with the app. A merchant matches when its key equals an entry
 * or starts with one followed by a space ("target" matches "target t 1234 fairfax").
 * Nothing is looked up online.
 */
const D: Record<string, string[]> = {
  groceries: ['h mart', 'trader joes', 'trader joe s', 'whole foods', 'wholefds', 'safeway', 'giant', 'giant food', 'kroger', 'aldi', 'lidl', 'wegmans', 'harris teeter', 'costco', 'costco whse', 'sams club', 'food lion', 'publix', 'lotte', 'lotte plaza', 'instacart', 'sprouts', 'heb', 'meijer', 'stop & shop', 'fresh market'],
  dining: ['mcdonalds', 'starbucks', 'chipotle', 'panera', 'panera bread', 'chick fil a', 'subway', 'dunkin', 'taco bell', 'wendys', 'burger king', 'dominos', 'pizza hut', 'papa johns', 'five guys', 'shake shack', 'sweetgreen', 'cava', 'popeyes', 'kfc', 'doordash', 'uber eats', 'grubhub', 'panda express', 'in n out', 'ihop', 'dennys', 'olive garden', 'jersey mikes', 'wingstop', 'dairy queen', 'tilly kitchen', 'noodles and company', 'kungfutea', 'kung fu tea', 'gong cha', 'paris baguette', 'le pain', 'dolcezza'],
  transport: ['uber', 'uber trip', 'lyft', 'shell', 'shell oil', 'exxon', 'exxonmobil', 'bp', 'chevron', 'sunoco', 'wawa', 'sheetz', 'citgo', 'marathon', 'speedway', '7 eleven', 'wmata', 'smartrip', 'ez pass', 'ezpass', 'e zpass', 'parkmobile', 'spothero', 'amtrak', 'valvoline', 'jiffy lube', 'tesla supercharger'],
  shopping: ['target', 'walmart', 'wal mart', 'wm supercenter', 'amazon', 'amazon mktpl', 'amazon mktplace', 'amzn mktp', 'amzn', 'best buy', 'ikea', 'tj maxx', 'marshalls', 'ross', 'old navy', 'gap', 'nike', 'uniqlo', 'h&m', 'zara', 'macys', 'nordstrom', 'kohls', 'ebay', 'etsy', 'apple store', 'b&h photo', 'temu', 'shein', 'five below', 'dollar tree', 'dollar general', 'savers', 'goodwill'],
  bills: ['verizon', 'vzwrlss', 't mobile', 'tmobile', 'at&t', 'att', 'comcast', 'xfinity', 'cox', 'dominion energy', 'washington gas', 'geico', 'progressive', 'state farm', 'allstate', 'usaa', 'mint mobile', 'visible', 'google fi', 'prog universal', 'dominion energy billpay', 'washington gas payment'],
  subscriptions: ['netflix', 'spotify', 'hulu', 'disney plus', 'disneyplus', 'hbo', 'max', 'youtube', 'youtubepremium', 'youtube premium', 'apple bill', 'apple com bill', 'icloud', 'audible', 'adobe', 'openai', 'chatgpt', 'anthropic', 'claude ai', 'dropbox', 'google one', 'google storage', 'amazon prime', 'prime video', 'paramount', 'peacock', 'nytimes', 'patreon', 'github', 'notion', 'canva', 'microsoft', 'microsoft 365'],
  entertainment: ['amc', 'amc theatres', 'regal', 'cinemark', 'ticketmaster', 'stubhub', 'steam', 'steamgames', 'playstation', 'nintendo', 'xbox', 'fandango', 'topgolf', 'dave & busters', 'escapology', 'fever'],
  health: ['cvs', 'cvs pharmacy', 'walgreens', 'rite aid', 'kaiser', 'labcorp', 'quest diagnostics', 'planet fitness', 'la fitness', 'golds gym', 'onelife fitness', 'express scripts'],
  home: ['home depot', 'the home depot', 'lowes', 'ace hardware', 'bed bath', 'wayfair', 'homegoods', 'container store', 'petsmart', 'petco', 'chewy'],
  travel: ['airbnb', 'booking', 'expedia', 'hotels', 'marriott', 'hilton', 'hyatt', 'delta', 'delta air', 'united', 'united airlines', 'american airlines', 'american air', 'southwest', 'southwes', 'jetblue', 'spirit airl', 'turkish airlines', 'hertz', 'enterprise rent a car', 'avis', 'turo'],
  personal: ['great clips', 'supercuts', 'sephora', 'ulta', 'bath & body works'],
  education: ['coursera', 'udemy', 'duolingo', 'chegg', 'pearson'],
};

const lookup = new Map<string, string>();
for (const [category, names] of Object.entries(D)) for (const n of names) lookup.set(n, category);

export function directoryCategory(key: string): string | null {
  const words = key.split(' ');
  // Longest match first, so "uber eats" is dining and "uber" alone is transport.
  for (let n = Math.min(words.length, 4); n >= 1; n--) {
    const hit = lookup.get(words.slice(0, n).join(' '));
    if (hit) return hit;
  }
  return null;
}

/** Words that give a merchant's kind away when the list above does not know it. */
const HINTS: Array<[RegExp, string]> = [
  [/\b(pharmacy|dental|dentist|clinic|medical|hospital|urgent care|optical|vision|fitness|gym)\b/, 'health'],
  [/\b(grocery|grocer|market|supermarket|mart|foods|farmers)\b/, 'groceries'],
  [/\b(restaurant|kitchen|cafe|coffee|pizza|pizzeria|grill|bbq|sushi|ramen|taqueria|bakery|deli|diner|bistro|burger|tacos|noodle|noodles|kebab|kabob|bar|pub|brewery|tea|teas|boba|donut|steakhouse|eatery|cuisine|gelato|shawarma|falafel|chicken|baguette|hot pot|ramen)\b/, 'dining'],
  [/\b(gas|fuel|parking|garage|toll|transit|metro|taxi|car wash|auto)\b/, 'transport'],
  [/\b(airlines?|airways|hotel|inn|resort|motel|hostel)\b/, 'travel'],
  [/\b(cinema|theatre|theater|museum|bowling|arcade|tvod|putt|golf|escape)\b/, 'entertainment'],
  [/\b(salon|barber|spa|nails)\b/, 'personal'],
  [/\b(hardware|furniture|plumbing|veterinary|vet|pet)\b/, 'home'],
  [/\b(university|college|school|tuition|bookstore)\b/, 'education'],
  [/\b(electric|energy|water|utility|utilities|insurance|wireless|internet)\b/, 'bills'],
];

export function hintCategory(key: string): string | null {
  for (const [re, category] of HINTS) if (re.test(key)) return category;
  return null;
}
