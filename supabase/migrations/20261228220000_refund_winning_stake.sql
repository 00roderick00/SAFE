-- A winning raid returns the attacker's token stake. Only a failed raid
-- loses it. The reason is recorded on the ledger so History and audits
-- can tell a refund from loot.

alter type ledger_reason add value if not exists 'attack_stake_return';
