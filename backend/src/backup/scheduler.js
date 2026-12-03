const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

// The most recent moment (PC clock) at which the daily backup became due: today at "time" (such
// as "02:00"), or yesterday at that time if it has not been reached yet today.
function lastDueTime(now, time) {
  const [hour, minute] = time.split(':').map(Number);
  const due = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute, 0, 0);
  if (due > now) due.setDate(due.getDate() - 1);
  return due;
}

// Runs the daily backup. Every check asks "is there an automatic backup since the last due time?"
// so a PC that was switched off at 02:00 makes the backup as soon as the app starts again.
function createBackupScheduler({ service, db, time, clock = () => new Date(), checkEveryMs = 10 * MINUTE, retryAfterFailureMs = HOUR, log = console }) {
  let timer = null;
  let busy = false;

  async function check() {
    if (busy) return null;
    busy = true;
    try {
      // Backups that missed the external drive earlier get another chance.
      const copied = await service.retryExternalCopies();
      if (copied > 0) log.log(`Copied ${copied} earlier backup(s) to the external drive.`);

      const now = clock();
      const due = lastDueTime(now, time);
      const latest = await db('backups_history').where({ backup_type: 'automatic' }).orderBy('created_at', 'desc').first();
      if (latest) {
        const madeAt = new Date(latest.created_at);
        if (latest.status === 'completed' && madeAt >= due) return null;
        // After a failure, wait before trying again so a broken disk does not fill the history.
        if (latest.status === 'failed' && now - madeAt < retryAfterFailureMs) return null;
        if (latest.status === 'started' && now - madeAt < retryAfterFailureMs) return null;
      }

      const result = await service.runBackup({ type: 'automatic' });
      if (result.status === 'completed') {
        log.log(`Daily backup saved: ${result.fileName} (external copy: ${result.externalCopy})`);
        if (result.externalCopyProblem) log.warn(`WARNING: ${result.externalCopyProblem}`);
        if (result.photos && result.photos.failed > 0) log.warn(`WARNING: ${result.photos.failed} item photo(s) could not be copied.`);
        const pruned = await service.pruneOldBackups();
        if (pruned.removed > 0) log.log(`Removed ${pruned.removed} old backup file(s) from this PC (copies are on the external drive).`);
      } else {
        log.error(`WARNING: the daily backup failed: ${result.error}`);
      }
      return result;
    } catch (error) {
      log.error(`WARNING: the backup check failed: ${error.message}`);
      return null;
    } finally {
      busy = false;
    }
  }

  function start() {
    check();
    timer = setInterval(check, checkEveryMs);
    // The timer must not keep the program alive when everything else has stopped.
    timer.unref();
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  return { check, start, stop };
}

module.exports = { createBackupScheduler, lastDueTime };
