# Historical accounting batch P0-H01: original POS receipt facts

Status: IMPLEMENTED on review branch; full CI, release and authenticated acceptance pending.

The existing historical register stores immutable snapshots, not financial journal entries. The first correction reuses its existing receipt-date column and validated receipt helper. Old POS receipts require an explicitly entered received amount (zero if genuinely unpaid), original receipt date and original payment method when paid. Bill date remains independent. The live POS defaults are not trusted. Old history rows with missing receipt dates remain explicitly unknown; no backfill, cash posting, real payment, stock change, room change, quota consumption or new GST invoice is authorized.

No schema migration is required for this candidate. Retain existing RLS, table permissions and duplicate-request semantics. Test only synthetic data. The change applies to the existing historical POS form; professional-workspace entry parity and multi-receipt/split-payment support still require review. Old guest same-day records remain blocked by existing database constraints; a separate migration needs overlap/time semantics and restore evidence.

Next P0 batches: read-only migration/import reconciliation preview, canonical source-once accounting design, opening balances and dated reports; verify the existing release gates before any financial posting or schema change. Complete real property reconciliation only with verified source documents. No private business or guest data belongs in this repository.
