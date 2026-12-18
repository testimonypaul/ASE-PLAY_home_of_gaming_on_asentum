# Archived $PLAY sale event export

This document describes a historical, read-only export of activity from an earlier $PLAY sale contract. It is retained for migration audit context only and is not the source of truth for current token balances, current presale allocations, or current claims.

- Network used by the historical export: Asentum testnet, chain ID 1423.
- The exporter used read-only Asentum MCP methods to inspect indexed incoming transactions and finalized receipt events.
- The workflow set `ASENTUM_DISABLE_WRITES=1`; it did not submit state-changing methods, transfers, deployments, or imports.
- Export artifacts were uploaded to GitHub Actions for a limited retention period.

Historical exports may contain wallet-level transaction information and should be treated as restricted operational data. Do not publish individual wallet allocations, wallet identifiers, or buyer manifests in repository documentation. Do not import from a partial or unreconciled export.

The export workflow and script are migration utilities only. Review their current configuration and output before running them; a successful export does not authorize token transfers or claims.
