const { standardColumns, wholeNumber, oneOf } = require('../src/db/schema');

// Control tables: the audit history and the list of backups.
exports.up = async (knex) => {
  // Who changed what, and when. Rows are never edited or deleted. previous_values and
  // new_values hold the data before and after the change as JSON text.
  await knex.schema.createTable('audit_logs', (t) => {
    standardColumns(knex, t);
    t.text('user_id').notNullable().references('id').inTable('users');
    t.text('user_name').notNullable();
    t.text('action').notNullable();
    t.text('module').notNullable();
    t.text('record_id');
    t.text('previous_values');
    t.text('new_values');
    t.text('device_info');
    t.index(['branch_id', 'module', 'record_id']);
    t.index(['branch_id', 'created_at']);
    t.check('user_id = created_by', [], 'audit_logs_user_is_creator');
    t.check('previous_values is null or json_valid(previous_values)', [], 'audit_logs_previous_json');
    t.check('new_values is null or json_valid(new_values)', [], 'audit_logs_new_json');
  });

  // A record of every backup made, checked and copied to the external drive.
  await knex.schema.createTable('backups_history', (t) => {
    standardColumns(knex, t);
    t.text('backup_type').notNullable();
    oneOf(t, 'backup_type', ['automatic', 'manual']);
    t.text('file_name').notNullable();
    t.text('file_path').notNullable();
    wholeNumber(t, 'size_bytes', { nullable: true });
    t.text('status').notNullable().defaultTo('started');
    oneOf(t, 'status', ['started', 'completed', 'failed']);
    t.text('verification_status').notNullable().defaultTo('not_verified');
    oneOf(t, 'verification_status', ['not_verified', 'ok', 'failed']);
    t.text('verified_at');
    t.text('external_copy_status').notNullable().defaultTo('not_attempted');
    oneOf(t, 'external_copy_status', ['not_attempted', 'copied', 'failed', 'drive_missing']);
    t.text('external_copy_path');
    t.text('error_message');
    t.text('completed_at');
    t.index(['branch_id', 'created_at']);
  });
};

exports.down = async (knex) => {
  await knex.schema.dropTable('backups_history');
  await knex.schema.dropTable('audit_logs');
};
