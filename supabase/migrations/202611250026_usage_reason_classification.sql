-- Existing rows stay untouched; new postings must preserve report classification.
alter table piko_private.manual_usages
  add constraint manual_usages_kind_reason_match
  check ((kind = 'WASTE') = (reason in ('EXPIRED', 'DAMAGED', 'LOST', 'OTHER'))) not valid;
