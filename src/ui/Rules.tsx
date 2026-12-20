import { useEffect, useState } from 'react';
import { categoryName } from '../lib/categorize/categories';
import { listRules, removeRule, type Rule } from '../lib/categorize/classify';
import { merchantName } from '../lib/categorize/normalize';
import { vault } from './shared';

/** The merchant rules you have made, with a way to remove each. */
export function Rules() {
  const [rules, setRules] = useState<Rule[] | null>(null);
  const reload = () => void listRules(vault).then(setRules);
  useEffect(reload, []);

  return (
    <section className="card">
      <h2>Your rules</h2>
      {rules && rules.length === 0 && <p className="muted">None yet. When you pick a category and leave "Always use this" on, the rule appears here.</p>}
      {rules?.map((r) => (
        <div className="row" key={r.merchantKey}>
          <span>
            {merchantName(r.merchantKey)}
            <br />
            <span className="muted">{categoryName(r.category)}</span>
          </span>
          <button className="secondary" onClick={() => void removeRule(vault, r.merchantKey).then(reload)}>Remove</button>
        </div>
      ))}
    </section>
  );
}
