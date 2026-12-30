# Private alpha: backup and restore

The managed database makes a daily backup. Make one by hand before every update (`fly mpg backup`).

Restoring creates a **new** database: `fly mpg restore`. Then attach the app to it and restart. The damaged one stays until it is deleted by hand.
Everything played after the backup is lost, so ask the owner first and tell the testers.

**Not rehearsed yet.** Do one restore into a spare database before friends are invited; a spare database costs money while it exists.
