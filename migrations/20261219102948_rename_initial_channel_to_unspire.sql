-- The server's first channel, which every account joins (`INITIAL_CHANNEL_ID`), is named after the
-- product. Left alone where an operator has already renamed it, or where another channel already
-- has the name.
UPDATE channels
SET name = 'Unspire'
WHERE id = 1
  AND name = 'ShieldBattery'
  AND NOT EXISTS (SELECT 1 FROM channels WHERE lower(name) = 'unspire');
