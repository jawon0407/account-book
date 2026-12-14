-- Store only a closed payment-instrument label, never the raw instrument text or a new number.
alter table finance.notification_receipts add column payment_instrument text;
alter table finance.notification_receipts add constraint notification_receipts_payment_instrument check (
  payment_instrument is null
  or (payment_instrument = 'kb-check-card' and (
    (source_app = 'com.kbstar.kbbank' and parser_version = 'kb-v1')
    or (source_app = 'viva.republica.toss' and parser_version = 'toss-v1')
  ))
  or (payment_instrument in ('toss-bank', 'unknown')
    and source_app = 'viva.republica.toss' and parser_version = 'toss-v1')
);
grant insert(payment_instrument) on finance.notification_receipts to app_api;

-- An explicitly unknown instrument can be reviewed even before any possible original is found.
-- A withdrawal may discard it while it still has no matches.
alter table finance.notification_review_candidates
  drop constraint notification_review_candidates_possible_ids_check;
alter table finance.notification_review_candidates
  add constraint notification_review_candidates_possible_ids_check
  check (cardinality(possible_ids) <= 20 and
    (cardinality(possible_ids) > 0 or state in ('pending', 'discarded')));
