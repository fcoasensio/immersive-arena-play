# Project rules

- Gift-voucher rules (price, validity, minimums, code format) live only in `supabase/functions/_shared/bonos-reglas.ts`, a dependency-free file; `src/lib/bonosRegalo.ts` re-exports it. Why: the website and the server must never disagree on a voucher rule.
