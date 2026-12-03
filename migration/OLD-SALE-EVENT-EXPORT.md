# Old $PLAY sale event export

The GitHub Actions workflow runs the official Asentum MCP read-only tools against the old sale contract and exports every indexed incoming transaction plus its finalized receipt events.

- Network: Asentum testnet, chain ID 1423.
- Contract: ase1dt0h0zctll4tz8zuu5cav7xupmpccjgndztaqw.
- Tools: get_chain_status, list_address_txs, get_receipt.
- No Console token or wallet key is used.
- ASENTUM_DISABLE_WRITES=1 is set; no state-changing methods, transfers, deployments or imports are performed.

The artifact contains old-sale-purchase-events.json and summary.json. The exporter verifies the event sum against 30,906,326.8 PLAY and checks that the specified test wallet accounts for exactly 13 PLAY. It removes that wallet's entire 13 PLAY allocation from the genuine-buyer manifest.

A failed or unreconciled run still uploads partial output for inspection. Do not import from an incomplete export.

A push changing this workflow or exporter on branch migration/export-old-sale-events triggers the job.
