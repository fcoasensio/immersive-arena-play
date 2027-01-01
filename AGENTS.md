# Project rules

- Gift-voucher rules (price, validity, minimums, code format) live only in `supabase/functions/_shared/bonos-reglas.ts`, a dependency-free file; `src/lib/bonosRegalo.ts` re-exports it. Why: the website and the server must never disagree on a voucher rule.
- SumUp is reached only from edge functions through the `udc_sumup` connector gateway (`supabase/functions/_shared/sumup.ts`); payment-status rules live in the dependency-free `_shared/pagos-reglas.ts`. Why: the key stays server-side and web and server share one rule set.
- A SumUp payment is applied only after re-reading the checkout from SumUp (`sincronizarPago`), never from the webhook body or the return URL. Why: SumUp webhooks are unsigned.
