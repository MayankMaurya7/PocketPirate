import {
  type ExpenseMovement,
  attributeExpenseDebts,
  debtsFromNets,
  expensePayers,
} from "@expense-tracker/shared";

/**
 * Group balances: who owes whom.
 *
 * Two things move money between members:
 * - a split group expense: every participant owes the payer their share
 *   (the payer's own share cancels out). When several people paid, the
 *   shared `attributeExpenseDebts` rule decides which participant owes
 *   which payer — the database's leave guard applies the same rule;
 * - a recorded settlement: the payer is credited and the payee debited.
 *
 * Debts are kept per unordered pair of members and per currency ("direct"
 * debts), so every number on screen can be traced to the expenses and
 * payments between those two people. The per-member net balances are
 * derived from the same pairwise ledger, so per currency they always sum to
 * zero.
 *
 * A group can instead opt into **simplified** debts (`groups.simplify_debts`).
 * The **plan** is computed from expenses alone: every member's net
 * position per currency is re-paired with `debtsFromNets` (the same sweep
 * the per-expense rule uses) — fewer payments, but a debt may point at
 * someone you never split with. Recorded payments are then netted **into
 * the plan's rows pair by pair**: a payment only ever reduces the row
 * between those two people, and paying more than the row shows as money
 * owed back to the payer, never rerouted through anyone else. So once the
 * expenses are in, recording payments changes nothing but the paid rows —
 * the earlier version re-paired everyone from nets that included the
 * payments, so every payment reshuffled unrelated rows (user report
 * 2026-10-14). The plan is redone only when an expense changes. The one
 * exception: when the paid rows close a loop (A owes B owes C owes A), the
 * loop is cancelled out, which shrinks every row in it — otherwise a group
 * whose nets are all zero could still list debts (`cancelCycles`).
 *
 * Net balances are the same in both modes, and the rows always sum to
 * them, so a member with a non-zero net is always in some row. The
 * database's leave guard (`private.has_unsettled_balance`) judges pairwise
 * when the flag is off and on net position when it is on; a member whose
 * net is zero but who still has rows (overpaid one person, still owes
 * another) is blocked here and allowed there — the UI is the stricter of
 * the two, never the other way round.
 */

/** A member's net position in one currency. Positive = is owed money. */
export type BalanceEntry = { currency: string; minorUnits: number };

/** `from` owes `to` this much, in one currency. Always positive. */
export type Debt = {
  from: string;
  to: string;
  currency: string;
  minorUnits: number;
};

export type LedgerExpense = {
  user_id: string;
  currency: string;
  amount_minor_units: number;
  expense_splits: ExpenseMovement[];
  /** Empty when `user_id` paid it all (see `expensePayers`). */
  expense_payers: ExpenseMovement[];
};

export type LedgerSettlement = {
  from_user_id: string;
  to_user_id: string;
  currency: string;
  amount_minor_units: number;
};

export type GroupLedger = {
  /** Non-zero pairwise debts, largest first. */
  debts: Debt[];
  /** Non-zero net positions per member (members with none are absent). */
  balances: Map<string, BalanceEntry[]>;
};

/** Stable key for an unordered pair; `a < b` after sorting. */
function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export type LedgerOptions = {
  /** Re-pair members from net positions instead of listing direct debts. */
  simplify?: boolean;
};

export function groupLedger(
  expenses: LedgerExpense[],
  settlements: LedgerSettlement[],
  { simplify = false }: LedgerOptions = {},
): GroupLedger {
  // pair key → currency → amount the lexically-first member owes the other
  // (negative when it is the other way round).
  const pairs = new Map<string, Map<string, number>>();

  // Record that `debtor` owes `creditor` `amount` more.
  const owe = (debtor: string, creditor: string, currency: string, amount: number) => {
    if (debtor === creditor || amount === 0) {
      return;
    }
    const key = pairKey(debtor, creditor);
    const byCurrency = pairs.get(key) ?? new Map<string, number>();
    const sign = debtor < creditor ? 1 : -1;
    byCurrency.set(currency, (byCurrency.get(currency) ?? 0) + sign * amount);
    pairs.set(key, byCurrency);
  };

  for (const expense of expenses) {
    // Un-split expenses move no money between members.
    if (expense.expense_splits.length === 0) {
      continue;
    }
    for (const debt of attributeExpenseDebts(
      expensePayers(expense),
      expense.expense_splits,
    )) {
      owe(debt.from, debt.to, expense.currency, debt.minorUnits);
    }
  }

  // The pairwise debts so far, i.e. from expenses alone: the simplified
  // plan is drawn from these before the payments are netted in (below).
  const pairDebts = (): Debt[] => {
    const list: Debt[] = [];
    for (const [key, byCurrency] of pairs) {
      const [first, second] = key.split("|") as [string, string];
      for (const [currency, net] of byCurrency) {
        if (net === 0) {
          continue;
        }
        const [from, to] = net > 0 ? [first, second] : [second, first];
        list.push({ from, to, currency, minorUnits: Math.abs(net) });
      }
    }
    return list;
  };
  const expenseDebts = simplify ? pairDebts() : [];

  for (const settlement of settlements) {
    // Paying someone reduces what you owe them (or makes them owe you).
    owe(
      settlement.to_user_id,
      settlement.from_user_id,
      settlement.currency,
      settlement.amount_minor_units,
    );
  }

  const debts = pairDebts();
  const ledger = new Map<string, Map<string, number>>();
  const credit = (userId: string, currency: string, delta: number) => {
    const byCurrency = ledger.get(userId) ?? new Map<string, number>();
    byCurrency.set(currency, (byCurrency.get(currency) ?? 0) + delta);
    ledger.set(userId, byCurrency);
  };
  for (const { from, to, currency, minorUnits } of debts) {
    credit(to, currency, minorUnits);
    credit(from, currency, -minorUnits);
  }

  const balances = new Map<string, BalanceEntry[]>();
  for (const [userId, byCurrency] of ledger) {
    const entries = [...byCurrency.entries()]
      .filter(([, minorUnits]) => minorUnits !== 0)
      .map(([currency, minorUnits]) => ({ currency, minorUnits }));
    if (entries.length > 0) {
      balances.set(userId, entries);
    }
  }

  if (!simplify) {
    debts.sort((a, b) => b.minorUnits - a.minorUnits);
    return { debts, balances };
  }

  // Simplified plan, per currency: everyone's net position from expenses
  // alone, re-paired by the sweep. Then each pair's recorded payments are
  // netted into that pair's row only — nothing else moves.
  const netsByCurrency = new Map<string, Map<string, number>>();
  for (const { from, to, currency, minorUnits } of expenseDebts) {
    const nets = netsByCurrency.get(currency) ?? new Map<string, number>();
    nets.set(to, (nets.get(to) ?? 0) + minorUnits);
    nets.set(from, (nets.get(from) ?? 0) - minorUnits);
    netsByCurrency.set(currency, nets);
  }
  // pair key → currency → what the lexically-first member owes the other.
  const planPairs = new Map<string, Map<string, number>>();
  const planOwe = (debtor: string, creditor: string, currency: string, amount: number) => {
    const key = pairKey(debtor, creditor);
    const byCurrency = planPairs.get(key) ?? new Map<string, number>();
    const sign = debtor < creditor ? 1 : -1;
    byCurrency.set(currency, (byCurrency.get(currency) ?? 0) + sign * amount);
    planPairs.set(key, byCurrency);
  };
  for (const [currency, nets] of netsByCurrency) {
    for (const debt of debtsFromNets(nets)) {
      planOwe(debt.from, debt.to, currency, debt.minorUnits);
    }
  }
  for (const settlement of settlements) {
    planOwe(
      settlement.to_user_id,
      settlement.from_user_id,
      settlement.currency,
      settlement.amount_minor_units,
    );
  }

  const simplified: Debt[] = [];
  for (const [key, byCurrency] of planPairs) {
    const [first, second] = key.split("|") as [string, string];
    for (const [currency, net] of byCurrency) {
      if (net === 0) {
        continue;
      }
      const [from, to] = net > 0 ? [first, second] : [second, first];
      simplified.push({ from, to, currency, minorUnits: Math.abs(net) });
    }
  }
  const settled = cancelCycles(simplified);
  settled.sort((a, b) => b.minorUnits - a.minorUnits);

  return { debts: settled, balances };
}

/**
 * Removes circular debts (A owes B, B owes C, C owes A) per currency by
 * subtracting the loop's smallest row from every row in it, until no loop
 * is left. Nobody's net changes, rows only shrink and no new pair appears.
 *
 * Payments made against an older plan, or to someone the plan doesn't
 * point at, leave such loops behind once netted into their own pair's
 * row: Thailand Trip (2026-12-18) had every net at zero yet showed six
 * rows in three loops.
 */
function cancelCycles(debts: Debt[]): Debt[] {
  const byCurrency = new Map<string, Debt[]>();
  for (const debt of debts) {
    const list = byCurrency.get(debt.currency) ?? [];
    list.push({ ...debt });
    byCurrency.set(debt.currency, list);
  }

  const result: Debt[] = [];
  for (const list of byCurrency.values()) {
    // Deterministic order, so the same ledger always cancels the same way.
    list.sort((a, b) =>
      a.from !== b.from ? (a.from < b.from ? -1 : 1) : a.to < b.to ? -1 : a.to > b.to ? 1 : 0,
    );
    for (;;) {
      const cycle = findCycle(list.filter((debt) => debt.minorUnits > 0));
      if (!cycle) {
        break;
      }
      const smallest = Math.min(...cycle.map((debt) => debt.minorUnits));
      for (const debt of cycle) {
        debt.minorUnits -= smallest;
      }
    }
    result.push(...list.filter((debt) => debt.minorUnits > 0));
  }
  return result;
}

/** The rows of one directed loop among `debts`, or null when there is none. */
function findCycle(debts: Debt[]): Debt[] | null {
  const outgoing = new Map<string, Debt[]>();
  for (const debt of debts) {
    const list = outgoing.get(debt.from) ?? [];
    list.push(debt);
    outgoing.set(debt.from, list);
  }

  const done = new Set<string>();
  // Depth-first walk; `path` holds the rows from the start to the current
  // member, `onPath` the members on it.
  const visit = (member: string, path: Debt[], onPath: Set<string>): Debt[] | null => {
    onPath.add(member);
    for (const debt of outgoing.get(member) ?? []) {
      if (onPath.has(debt.to)) {
        const start = path.findIndex((row) => row.from === debt.to);
        return [...path.slice(start === -1 ? path.length : start), debt];
      }
      if (!done.has(debt.to)) {
        const found = visit(debt.to, [...path, debt], onPath);
        if (found) {
          return found;
        }
      }
    }
    onPath.delete(member);
    done.add(member);
    return null;
  };

  for (const member of outgoing.keys()) {
    if (!done.has(member)) {
      const found = visit(member, [], new Set());
      if (found) {
        return found;
      }
    }
  }
  return null;
}
