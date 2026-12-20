BEGIN;
SET TRANSACTION READ ONLY;

SELECT
  status,
  COALESCE(last_error, '<null>') AS last_error,
  count(*) AS row_count
FROM pending_frontier_transfers
GROUP BY status, COALESCE(last_error, '<null>')
ORDER BY status, last_error;

SELECT
  count(*) AS total_rows,
  count(*) FILTER (WHERE status = 'failed' AND last_error = 'not_opted_in')
    AS failed_not_opted_in_rows,
  count(*) FILTER (WHERE amount > 1000000000)
    AS amounts_above_ascend_total_supply
FROM pending_frontier_transfers;

ROLLBACK;
