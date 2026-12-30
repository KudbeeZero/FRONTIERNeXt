# When a copy stops being valid (2026-12-29)

| Copy | Valid until | How a change gets through |
|---|---|---|
| World in the server's memory | any write | Every request that is not a read marks it stale before and after; the next reader compares with PostgreSQL |
| World file in the browser | for ever, under its content's name | New content has a new name. Nothing needs to be deleted |
| Changes sent to a player | per connection, by version | A gap or a new server gives a full copy |
| Redis: sign-in number | first use or 5 min | taken and deleted in one step |
| Redis: quick replay | 24 h | never changes; PostgreSQL answers when it is missing |

Rules for new copies: name the owner and the longest age; private data carries the player's id in its name and is never shared; delete after the
transaction is committed, never inside it; when in doubt, let it expire. A reader who acts on an old copy is refused by PostgreSQL, not by the copy.
